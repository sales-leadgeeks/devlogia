"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type FeedbackDialogProps = {
  readonly isBusy: boolean;
  readonly onSend: (feedback: string) => void;
  readonly onClose: () => void;
};

/** Sends work back to its author. The reason is required: "no" alone does not help anybody. */
export function FeedbackDialog({ isBusy, onSend, onClose }: FeedbackDialogProps) {
  const [text, setText] = useState("");
  const feedback = text.trim();

  return (
    <Dialog
      title="Request changes"
      description="The author sees this note in the editor."
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" isBusy={isBusy} disabled={!feedback} onClick={() => onSend(feedback)}>
            Send feedback
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Label htmlFor="review-feedback">What should change?</Label>
        <Textarea
          id="review-feedback"
          value={text}
          maxLength={1000}
          className="min-h-28"
          onChange={(event) => setText(event.target.value)}
        />
      </div>
    </Dialog>
  );
}
