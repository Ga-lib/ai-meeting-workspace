import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const PASSWORD = "correct horse battery";

async function healthy(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow, "no sideways scrolling").toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
}

async function register(page: Page, name: string) {
  const email = `${crypto.randomUUID()}@example.com`;
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  return email;
}

const problems: string[] = [];
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("Failed to load resource"))
      problems.push(message.text());
  });
});
test.afterEach(() => expect(problems).toEqual([]));

test("a visitor explores the demo", async ({ page }) => {
  await page.goto("/");
  await healthy(page, "landing");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page.getByRole("heading", { name: "Pricing and launch date" })).toBeVisible();
  await healthy(page, "meetings");

  await page.getByRole("link", { name: /Pricing and launch date/ }).click();
  await page.getByRole("link", { name: "Line 11" }).click();
  await expect(page.locator("#line-11")).toHaveClass("lit");
  await expect(page.locator("#line-11")).toBeInViewport();
  await healthy(page, "meeting");

  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  await page.getByLabel("Owner").selectOption("Imran");
  await page.getByLabel(/Status of “Get the rider/).selectOption("Done");
  await expect(page.getByRole("heading", { name: "Done 2" })).toBeVisible();
  await healthy(page, "tasks");

  await page.getByRole("link", { name: "Ask", exact: true }).click();
  await page.getByRole("button", { name: "What price did we agree on?" }).click();
  await expect(page.getByText("1,450 taka for five lunches", { exact: false }).first()).toBeVisible();
  await healthy(page, "ask");
  await page.getByRole("link", { name: "Source 1" }).click();
  await expect(page.locator(".lit")).toBeInViewport();
});

test("a new user adds a meeting and works on its tasks", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Enter your name.")).toBeVisible();
  const email = await register(page, "Rafi");
  await page.getByRole("link", { name: "Add a meeting" }).click();
  await page.getByRole("button", { name: "Save and read it" }).click();
  await expect(page.getByText("Give the meeting a title.")).toBeVisible();
  await page.getByRole("button", { name: "Use an example" }).click();
  await healthy(page, "new-meeting");
  await page.getByRole("button", { name: "Save and read it" }).click();
  await expect(page.getByText("Book the museum")).toBeVisible();

  await page.getByRole("button", { name: "Edit “Book the museum”" }).click();
  await page.getByLabel("Owner").fill("Sadia");
  await healthy(page, "edit-task");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Sadia · Due")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Sadia · Due")).toBeVisible();

  await page.getByRole("button", { name: "Edit “Take the museum visit on the 21st”" }).click();
  await page.getByLabel("Text").fill("The museum visit is on 21 January");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("The museum visit is on 21 January", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Write a follow-up" }).click();
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue(
    /- The museum visit is on 21 January\n/,
  );
  await healthy(page, "follow-up");
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download due dates for your calendar" }).click();
  expect((await download).suggestedFilename()).toBe("afterword-tasks.ics");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("banner").getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("wrong password");
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("The email or password is wrong.");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Staff room catch-up" })).toBeVisible();
});

test("a recording becomes a transcript to check", async ({ page }) => {
  await page.goto("/");
  await register(page, "Rafi");
  await page.getByRole("link", { name: "Add a meeting" }).click();
  const seconds = 70;
  const sound = Buffer.alloc(44 + seconds * 8000 * 2);
  sound.write("RIFF", 0);
  sound.writeUInt32LE(sound.length - 8, 4);
  sound.write("WAVEfmt ", 8);
  sound.writeUInt32LE(16, 16);
  sound.writeUInt16LE(1, 20);
  sound.writeUInt16LE(1, 22);
  sound.writeUInt32LE(8000, 24);
  sound.writeUInt32LE(16000, 28);
  sound.writeUInt16LE(2, 32);
  sound.writeUInt16LE(16, 34);
  sound.write("data", 36);
  sound.writeUInt32LE(sound.length - 44, 40);
  const picker = page.getByLabel("Open a recording or file");
  await picker.setInputFiles({ name: "Staff room.wav", mimeType: "audio/wav", buffer: sound });
  await expect(page.getByText("Check the text before you save it.")).toBeVisible();
  const line = "I will book the museum tomorrow.\nRima writes the form.";
  await expect(page.getByLabel("Transcript or notes")).toHaveValue(`${line}\n${line}`);
  await expect(page.getByLabel("Title")).toHaveValue("Staff room");
  await healthy(page, "recording");

  await picker.setInputFiles({ name: "broken.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("no") });
  await expect(page.getByText("Your browser can't open this recording.")).toBeVisible();
  await expect(page.getByLabel("Transcript or notes")).toHaveValue(`${line}\n${line}`);
});

test("a teammate joins by link and can only read", async ({ page, browser, baseURL }) => {
  await page.goto("/");
  await register(page, "Rafi");
  await page.getByRole("link", { name: "Team", exact: true }).click();
  await page.getByLabel("They join as").selectOption("Viewer");
  await page.getByRole("button", { name: "Create an invite link" }).click();
  const url = await page.getByLabel("Invite link").inputValue();
  await healthy(page, "team");

  const other = await browser.newContext({ ...(baseURL ? { baseURL } : {}) });
  const guest = await other.newPage();
  await guest.goto(url);
  await expect(guest.getByText("You've been invited to a workspace.")).toBeVisible();
  await register(guest, "Vera");
  await guest.getByRole("button", { name: "Join" }).click();
  await expect(guest.getByLabel("Workspace")).toHaveValue(/.+/);
  await expect(guest.getByText("No meetings yet. An editor can add one.")).toBeVisible();
  await expect(guest.getByRole("link", { name: "Add a meeting" })).toHaveCount(0);
  await other.close();
});

test("the server being down is explained, with a way to retry", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page.getByRole("heading", { name: "Meetings", exact: true })).toBeVisible();
  await page.route("**/tasks", (route) => route.abort());
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  await expect(page.getByText("Can't reach the server.")).toBeVisible({ timeout: 15_000 });
  await page.unroute("**/tasks");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Get the rider contract signed")).toBeVisible();
});
