// The app's own yes/no dialog, in place of the browser's confirm() (which on Android shows the
// system box: serif font, English CANCEL/OK). Shared by every page (styles: .ask-dialog in theme.css).
//   if (!(await askConfirm("이 기록을 지울까요? 되돌릴 수 없어요."))) return;
// The text up to the first "?" is the question; anything after it is the explanation below.
// Words in the question choose the button: 지울 → 지우기 (red), 뺄 → 빼기 (red), and so on.
const VERBS = [
  [/지울까요|지우고/, "지우기", true],
  [/뺄까요/, "빼기", true],
  [/끊을까요/, "연결 끊기", true],
  [/끌까요/, "끄기", true],
  [/되돌릴까요/, "되돌리기", false],
  [/업데이트할까요/, "업데이트", false],
  [/저장하고 나갈까요/, "저장하고 나가기", false],
  [/저장할까요/, "저장", false],
];

export function askConfirm(message, opts = {}) {
  const text = String(message);
  const q = text.indexOf("?");
  const title = (q >= 0 ? text.slice(0, q + 1) : text).trim();
  const desc = (opts.desc ?? (q >= 0 ? text.slice(q + 1) : "")).trim();
  const verb = VERBS.find(([re]) => re.test(title));
  const ok = opts.ok ?? verb?.[1] ?? "확인";
  const danger = opts.danger ?? verb?.[2] ?? false;
  const cancel = opts.cancel ?? "취소";
  // `stay`: the safe answer is the big one on the right (leaving would lose something)
  const no = `<button type="button" class="btn ${opts.stay ? "primary " : ""}ask-cancel">${cancel}</button>`;
  const yes = `<button type="submit" class="btn ${opts.stay ? "" : danger ? "danger " : "primary "}ask-ok">${ok}</button>`;
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "ask-dialog confirm-dialog";
    const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    d.innerHTML = `<form method="dialog" class="ask-inner">
      <h2>${esc(title)}</h2>${desc ? `<p class="ask-desc">${esc(desc).replace(/\n/g, "<br>")}</p>` : ""}
      <div class="ask-actions">${opts.stay ? yes + no : no + yes}</div>
    </form>`;
    document.body.append(d);
    let result = false;
    d.querySelector(".ask-cancel").addEventListener("click", () => d.close());
    d.addEventListener("click", (e) => {
      if (e.target === d) d.close();
    });
    d.querySelector("form").addEventListener("submit", () => {
      result = true;
    });
    d.addEventListener("close", () => {
      d.remove();
      resolve(result);
    });
    d.showModal();
  });
}
