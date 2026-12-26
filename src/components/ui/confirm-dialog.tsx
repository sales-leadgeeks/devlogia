"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

type ConfirmDialogProps = {
  readonly title: string;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly confirmLabel: string;
  readonly isDestructive?: boolean;
  readonly isBusy?: boolean;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
};

/** Asks before something that cannot be undone. Replaces `window.confirm`. */
export function ConfirmDialog(props: ConfirmDialogProps) {
  return (
    <Dialog
      isAlert
      size="sm"
      title={props.title}
      description={props.description}
      onClose={props.onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={props.onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={props.isDestructive ? "destructive" : "default"}
            onClick={props.onConfirm}
            disabled={props.isBusy}
          >
            {props.confirmLabel}
          </Button>
        </>
      }
    >
      {props.children}
    </Dialog>
  );
}
