import { igOn, sendText } from "@/lib/ig/api";
import { chatOfOrder, rememberOurs } from "@/lib/ig/store";

/** Paid (called once per order): say so in the Instagram chat it came from, if it came from one. */
export async function tellChatPaid(orderId: string, sheets: number) {
  if (!igOn()) return;
  const id = await chatOfOrder(orderId);
  if (id) await rememberOurs(await sendText(id, `Paid, thank you! ${sheets === 1 ? "Your sheet is" : `Your ${sheets} sheets are`} in line to be printed and mailed. Your receipt is in your email. Questions? Just write here.`));
}
