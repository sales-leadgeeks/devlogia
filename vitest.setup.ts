import "@testing-library/jest-dom/vitest";

process.env.DATABASE_URL ??= "fake://stub";

// jsdom knows the <dialog> element but not how to open one as a modal.
if (typeof HTMLDialogElement !== "undefined" && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
}
