import worker, { LoginGuard } from "../../worker/index";

export { LoginGuard };

const READ = {
  summary: "The museum visit is on 21 January and the broken projector will be replaced.",
  decisions: [{ text: "Take the museum visit on the 21st", line: 3 }],
  tasks: [{ text: "Book the museum", line: 4, owner: "Kamal", due: "tomorrow" }],
  questions: [{ text: "Is there money left in the equipment budget?", line: 9 }],
};
const ANSWER = {
  found: true,
  sentences: [{ text: "The weekly plan costs 1,450 taka for five lunches.", sources: [2] }],
};

/** The real app with a scripted model, so browser tests are free and give the same result each time. */
const AI = {
  async run(_model: string, input: { messages: { content: string }[] }) {
    const reply = input.messages[0]?.content.startsWith("You read") ? READ : ANSWER;
    return { choices: [{ message: { content: JSON.stringify(reply) } }] };
  },
};

export default {
  fetch: (request, env, ctx) => worker.fetch(request, { ...env, AI: AI as unknown as Ai }, ctx),
} satisfies ExportedHandler<Env>;
