import type { AdminMessage } from "~/shared/types";
import { Banner } from "./ui/banner";

const TONE_BY_LABEL = {
  urgent: "danger",
  important: "warning",
  normal: "success",
} as const;

/** Announcement strips at the top of the home and member pages. */
export function MessageBanners({ messages }: { messages: AdminMessage[] }) {
  if (messages.length === 0) return null;
  return (
    <div className="no-print mb-4 space-y-2">
      {messages.map((message) => (
        <Banner
          key={message.id}
          message={message.body}
          tone={TONE_BY_LABEL[message.label] ?? "success"}
        />
      ))}
    </div>
  );
}
