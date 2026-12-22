// What the model is told when the owner says no. The transcript recognises these words and
// draws a calm "Denied" row instead, so the instruction never reaches the screen.
export const DECLINED_ACTION = "The user declined this action.";
export const DECLINED_CONVERSATION = "The user did not approve this conversation action. Do not retry it without a new user request.";

export const isDenial = (text?: string) => text === DECLINED_ACTION || text === DECLINED_CONVERSATION;
