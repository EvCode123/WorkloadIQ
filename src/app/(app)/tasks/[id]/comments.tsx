"use client";
import { useActionState, useEffect, useRef, useTransition } from "react";
import { MessageSquare, Trash2 } from "lucide-react";
import { addComment, deleteComment } from "@/lib/actions/tasks";
import { Avatar } from "@/components/ui/avatar";
import { Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { useToast } from "@/components/ui/toast";
import { timeAgo } from "@/lib/utils";

interface Comment {
  id: string;
  body: string;
  createdAt: string;
  authorId: string | null;
  authorName: string;
}

export function Comments({
  taskId,
  comments,
  currentUserId,
  canModerate,
}: {
  taskId: string;
  comments: Comment[];
  currentUserId: string;
  canModerate: boolean;
}) {
  const [state, action] = useActionState(addComment, undefined);
  const formRef = useRef<HTMLFormElement>(null);
  const { toast } = useToast();
  const [, start] = useTransition();

  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);

  return (
    <div className="space-y-5">
      {comments.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-subtle">
          <MessageSquare className="h-4 w-4" /> No comments yet. Use comments for questions, blockers and handoffs.
        </p>
      ) : (
        <ul className="space-y-4">
          {comments.map((c) => (
            <li key={c.id} className="group flex gap-3">
              <Avatar name={c.authorName} size={30} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-medium">{c.authorName}</span>
                  <span className="text-xs text-subtle" suppressHydrationWarning>{timeAgo(c.createdAt)}</span>
                  {(c.authorId === currentUserId || canModerate) && (
                    <button
                      aria-label="Delete comment"
                      className="ml-auto rounded p-1 text-subtle opacity-0 hover:bg-surface-3 hover:text-st-over-ink focus:opacity-100 group-hover:opacity-100"
                      onClick={() => {
                        if (!confirm("Delete this comment?")) return;
                        start(async () => {
                          const res = await deleteComment(c.id, taskId);
                          if (!res.ok) toast("error", res.error);
                        });
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-fg">{c.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form ref={formRef} action={action} className="space-y-2">
        <input type="hidden" name="taskId" value={taskId} />
        <Textarea name="body" rows={3} required maxLength={5000} placeholder="Write a comment… Assignees and the task creator are notified." aria-label="New comment" />
        {(state?.error || state?.fieldErrors?.body) && <p className="text-xs text-st-over-ink">{state.error ?? state.fieldErrors?.body}</p>}
        <div className="flex justify-end">
          <SubmitButton size="sm" pendingText="Posting…">Post comment</SubmitButton>
        </div>
      </form>
    </div>
  );
}
