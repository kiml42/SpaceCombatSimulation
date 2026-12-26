/** Whether a modal dialog is open, whose keys the page under it leaves alone. */
export const modalOpen = (): boolean => document.querySelector("dialog:modal") !== null;
