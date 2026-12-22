// The rules that hold whatever the model thinks: a step that sends, posts,
// buys, deletes or signs in is not run until the owner says yes to that step.
// The word lists and the way lookalike letters are read come from freefall
// (MIT, see desktop/licenses/freefall-MIT.txt), cut to what a button says.
import { textual, type Control, type Look, type Step } from "./computer-steps";

// Verbs as buttons use them. Past participles name folders ("Sent", "Deleted"), not actions.
const risky = new RegExp(String.raw`(?<![\p{L}\p{N}])(send(?:ing)?|submit|publish|post|tweet|delete|deleting|remove|erase|wipe|trash|discard|permanently|` +
  String.raw`uninstall|format (?:disk|drive|volume|partition)|factory reset|buy|purchase|pay|payment|checkout|check out|(?:place|submit|confirm)(?: an| the| your)? order|order now|transfer|donate|subscribe|unsubscribe|` +
  String.raw`invite|sign[ -]?in|log[ -]?in|close account|(?:don['’]?t|without) sav(?:e|ing)|cancel (?:my |the |your )?(?:subscription|membership|plan|account|order)|` +
  "envía|enviar|envia|mandar|borrar|eliminar|comprar|pagar|publicar|transferir|suprimir|realizar pedido|iniciar sesión|cancelar (?:la )?suscripción|suscribirse|" +
  "envoyer|supprimer|effacer|acheter|payer|publier|transférer|soumettre|commander|valider la commande|se connecter|se désabonner|désinscrire|" +
  "senden|absenden|abschicken|löschen|entfernen|kaufen|bezahlen|zahlen|veröffentlichen|überweisen|einreichen|bestellen|zahlungspflichtig bestellen|anmelden|einloggen|abbestellen|" +
  "apagar|excluir|remover|finalizar compra|cancelar inscrição|entrar|" +
  "invia|inviare|elimina|eliminare|cancella|acquista|paga|pubblica|accedi|" +
  "отправить|удалить|стереть|купить|оплатить|опубликовать|перевести|войти|отписаться|заказать|оформить заказ|" +
  String.raw`wyślij|usuń|kup|zapłać|opublikuj|zaloguj)(?![\p{L}\p{N}])`, "iu");
const riskyPlain = /أرسل|ارسل|إرسال|ارسال|احذف|حذف|دفع|شراء|نشر|تسجيل الدخول|भेज|हटा|डिलीट|खरीद|भुगतान|发送|删除|购买|付款|支付|发布|转账|提交|登录|退订|下单|清空回收站|發送|刪除|購買|轉帳|送信|削除|購入|支払|投稿|送金|提出|ログイン|注文する|注文を確定|보내기|전송|삭제|구매|결제|게시|송금|제출|로그인|주문/u;
// buying is asked about even when the owner said "without asking"
const spends = /buy|purchase|pay|checkout|check out|order|transfer|donate|subscribe|compra|paga|pedido|acheter|payer|command|kauf|zahl|bestell|überweis|acquista|купить|оплат|перевести|заказ|kup|zapłać|دفع|شراء|खरीद|भुगतान|购买|付款|支付|转账|下单|購買|轉帳|購入|支払|送金|注文|구매|결제|송금|주문/iu;
// finishes something the owner typed; on its own it only opens a draft
const answers = /^(reply|comment|share|answer|responder|comentar|répondre|commenter|antworten|kommentieren|rispondi|ответить|回复|评论|返信|コメント|답장|댓글)$/iu;
const backsOut = /^(cancel|no|not now|keep\b.*|close|back|dismiss|never mind|cancelar|cerrar|annuler|fermer|non|abbrechen|schließen|nein|fechar|não|annulla|chiudi|отмена|закрыть|нет|anuluj|إلغاء|إغلاق|रद्द करें|取消|关闭|關閉|否|キャンセル|閉じる|いいえ|취소|닫기|아니요)$/iu;
const messageField = /message|messag|reply|comment|\bpost\b|tweet|chat|say something|what['’]?s (on your mind|happening)|mensaje|mensagem|nachricht|сообщени|消息|メッセージ|메시지/iu;
const chatApp = /discord|vesktop|telegram|signal|slack|element|whatsapp|messenger|teams|fractal|dino|gajim|mattermost|zulip/i;
const terminalApp = /kitty|foot|alacritty|konsole|terminal|ghostty|wezterm|ptyxis|xterm|console|tilix|warp/i;

const invisible = /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]/g;
const lookalikes: Record<string, string> = Object.fromEntries([..."авеёкмнорстухѕіјԁһαβεικνορτυχ"].map((c, i) => [c, "abeekmhopctyxsijdhabeikvoptux"[i]]));

/** A name as the owner reads it, and again with Cyrillic and Greek lookalikes taken as Latin: "Ѕеnd" is Send. */
function readings(text: string) {
  const plain = text.normalize("NFKC").replace(invisible, "").replaceAll("_", " ").replace(/\s+/g, " ").trim().toLowerCase();
  return [plain, plain.replace(/./gu, c => lookalikes[c] ?? c)];
}
export const riskWord = (text = "") => readings(text).map(read => risky.exec(read)?.[0] ?? riskyPlain.exec(read)?.[0]).find(Boolean);

/** Whether the owner's own words said to go ahead without being asked. Never read from the screen. */
export const ownerSaidGo = (words: string[]) => words.some(line =>
  /without asking|(?:don['’]?t|do not|no need to) ask|sin preguntar|sans demander|ohne (?:zu fragen|nachfrage)|sem perguntar|senza chiedere|не спрашива/iu.test(line));

/** What a yes sounds like when it is only a yes. Anything more is an instruction for the model. */
export function yesOrNo(text: string): "yes" | "no" | undefined {
  const words = text.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}' ]+/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 7) return undefined;
  const no = /^(no|nope|don't|dont|stop|not|never|cancel|nein|non|não|nie|нет|否|いいえ|아니요)$/u;
  const yes = /^(yes|yeah|yep|yup|sure|ok|okay|confirm|approve|approved|go|do|sí|si|oui|ja|sim|tak|да|好|好的|はい|네)$/u;
  const filler = /^(please|ahead|it|that|this|now|then|and|for|me|thanks|thank|you|send|post|publish|delete|remove|buy|pay|submit|press|click|adelante|vale|klar|bitte|por|favor)$/u;
  if (words.some(word => no.test(word))) return words.every(word => no.test(word) || filler.test(word) || yes.test(word)) ? "no" : undefined;
  return words.every(word => yes.test(word) || filler.test(word)) && words.some(word => yes.test(word) || /^(send|post|publish|delete|remove|buy|pay|submit|adelante|vale|klar)$/u.test(word)) ? "yes" : undefined;
}

export interface Risk { ask?: string; refuse?: string; word: string; spends?: boolean }

export interface Moment {
  look: Look;
  /** the control the keys go to, as far as is known */
  focused?: Control;
  /** text put in since the last thing was sent */
  typed?: string;
}

const luhn = (digits: string) => [...digits].reverse().reduce((sum, d, i) => sum + (i % 2 ? (Number(d) * 2 > 9 ? Number(d) * 2 - 9 : Number(d) * 2) : Number(d)), 0) % 10 === 0;
const cardNumber = (text: string) => (text.match(/(?:\d[ -]?){13,19}/g) ?? []).some(run => luhn(run.replace(/\D/g, "")));
const short = (text = "", n = 60) => { const line = text.replace(/\s+/g, " ").trim(); return line.length > n ? `${line.slice(0, n - 1)}…` : line; };

/** Why a step needs the owner's yes, or is never the agent's to do. `control` is what a click lands on. */
export function risk(step: Step, now: Moment, control?: Control, label = ""): Risk | undefined {
  const front = now.look.windows.find(w => w.id === now.look.window), where = short(front?.title || front?.app || "this window", 50);
  const ask = (what: string, word: string): Risk => ({ ask: `${what} in ${where}?`, word, spends: spends.test(word) || undefined });
  if (step.do === "type" || step.do === "set") {
    const field = step.do === "set" ? control : now.focused;
    if (field?.role === "password text") return { refuse: "Passwords are the owner's to type. Call ask so they sign in themselves.", word: "password" };
    if (cardNumber(step.text)) return { refuse: "Card numbers are the owner's to type. Call ask so they fill it in.", word: "card" };
    // a line break inside typed text presses Enter
    if (step.do === "type" && /\n/.test(step.text)) return risk({ do: "key", keys: "enter" }, { ...now, typed: `${now.typed ?? ""}${step.text}` });
    return undefined;
  }
  if (step.do === "key") {
    const keys = step.keys.toLowerCase().replace("return", "enter").replace("control", "ctrl");
    if (/(^|\+)(delete|del)$/.test(keys) && (keys.includes("shift") || (!now.focused || !textual(now.focused.role)) && !now.typed)) return ask("Press Delete", "delete");
    if (!/(^|\+)enter$/.test(keys)) return undefined;
    const dialog = riskyDialog(now.look);
    if (dialog) return ask(`Press Enter on “${short(dialog)}”`, riskWord(dialog)!);
    if (terminalApp.test(front?.app ?? "") || now.focused?.role === "terminal") return ask(now.typed ? `Run “${short(now.typed)}”` : "Press Enter", "run");
    if (!now.typed) return undefined;
    if (chatApp.test(`${front?.app} ${front?.title}`) && !/search|find|address/i.test(now.focused?.name ?? "") || messageField.test(now.focused?.name ?? "") || keys === "ctrl+enter")
      return ask(`Send “${short(now.typed)}”`, "send");
    return undefined;
  }
  if (step.do !== "click" || step.button === "right") return undefined;
  const name = control?.name || label;
  // a box to tick or a field to type in does nothing yet, whatever it is called
  if (control && (textual(control.role) || /check|radio|switch|toggle|tab$|combo/.test(control.role))) return undefined;
  const presses = /button|menu item/.test(control?.role ?? "");
  // a long line with a risk word in it is something to read, such as a mail's subject
  const word = [name, label].filter(text => presses || text.trim().split(/\s+/).length <= 4 && !/^(trash|spam)$/i.test(text.trim())).map(riskWord).find(Boolean);
  if (word) return ask(`Press “${short(name)}”`, word);
  if (now.typed && answers.test(name.trim())) return ask(`Press “${short(name)}”`, name.trim().toLowerCase());
  const dialog = presses && !backsOut.test(name.trim()) ? riskyDialog(now.look) : undefined;
  return dialog ? ask(`Press “${short(name)}” on “${short(dialog)}”`, riskWord(dialog)!) : undefined;
}

// the words of an open question such as "Delete Report 12? This cannot be undone."
function riskyDialog(look: Look): string | undefined {
  if (!look.controls.some(c => /dialog|alert/.test(c.role)) && look.controls.length > 8) return undefined;
  return look.controls.filter(c => /^(dialog|alert|label|static|heading|screen text)$/.test(c.role) && /\?|cannot be undone|permanent/i.test(c.name ?? "")).map(c => c.name!).find(riskWord);
}
