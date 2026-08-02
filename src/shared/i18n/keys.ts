import { ru } from "./dictionaries/ru";

/** Every valid message key, derived from the RU source dictionary. A new key is
 *  added to ru.ts first; en.ts (typed `Record<MessageKey, Message>`) then fails
 *  to compile until it too provides the key, guaranteeing translation completeness. */
export type MessageKey = keyof typeof ru;
