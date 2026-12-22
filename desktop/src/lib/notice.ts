/** Say something short in the app's status toast from a component that has no notice of its own. */
export const announce = (text: string) => window.dispatchEvent(new CustomEvent("ryoni:notice", { detail: text }));
