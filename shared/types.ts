export type Role = "owner" | "editor" | "viewer";
export type TaskStatus = "open" | "doing" | "done";
export type MeetingStatus = "new" | "reading" | "ready" | "failed";

export interface User {
  id: string;
  name: string;
  email: string;
  isDemo: boolean;
}
export interface Workspace {
  id: string;
  name: string;
  role: Role;
}
export interface Me {
  user: User;
  workspaces: Workspace[];
}
export interface MeetingRow {
  id: string;
  title: string;
  heldOn: string;
  status: MeetingStatus;
  summary: string | null;
  decisions: number;
  openTasks: number;
}
export interface Line {
  no: number;
  speaker: string | null;
  text: string;
}
export interface Note {
  id: string;
  kind: "decision" | "question";
  text: string;
  line: number;
}
export interface Task {
  id: string;
  meetingId: string | null;
  meetingTitle: string | null;
  line: number | null;
  title: string;
  owner: string | null;
  dueOn: string | null;
  dueText: string | null;
  status: TaskStatus;
  version: number;
}
export interface Meeting {
  id: string;
  title: string;
  heldOn: string;
  status: MeetingStatus;
  summary: string | null;
  lines: Line[];
  notes: Note[];
  tasks: Task[];
}
export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
}
export interface Invite {
  id: string;
  role: Role;
  expiresAt: number;
}
export interface Source {
  n: number;
  meetingId: string;
  meetingTitle: string;
  heldOn: string;
  line: number;
  speaker: string | null;
  text: string;
}
export interface Answer {
  found: boolean;
  text: string;
  sources: Source[];
}
export interface ApiError {
  error: { code: string; message: string; fields?: Record<string, string>; requestId: string };
}
export const LIMITS = {
  transcriptChars: 40_000,
  transcriptLines: 800,
  passwordMin: 10,
  audioMinutes: 20,
} as const;

/** Languages offered for a recording, by the code the speech model uses. */
export const LANGUAGES = {
  en: "English",
  bn: "Bangla (less accurate)",
  hi: "Hindi",
  ur: "Urdu",
  ar: "Arabic",
  zh: "Chinese",
  fr: "French",
  de: "German",
  id: "Indonesian",
  ja: "Japanese",
  pt: "Portuguese",
  es: "Spanish",
} as const;
export type Language = keyof typeof LANGUAGES;
export interface Transcribed {
  text: string;
  language: string | null;
}
