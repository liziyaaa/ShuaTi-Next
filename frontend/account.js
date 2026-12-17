// Mirrors study.accounts.account_name. The server always validates independently.
const email =
  /^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export function accountName(input, legacy = false) {
  const name = input.trim().toLowerCase();
  if (name.length > 150) return "";
  const phone = name
    .replace(/(\d)[- ](?=\d)/g, "$1")
    .match(/^(?:(?:\+|00)86)?(1[3-9]\d{9})$/);
  if (phone) return phone[1];
  if (email.test(name) && name.indexOf("@") <= 64) return name;
  if (legacy && /^[a-z0-9_]{3,30}$/.test(name)) return name;
  return "";
}
