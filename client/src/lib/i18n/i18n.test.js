import { describe, it, expect, afterEach } from "vitest";
import { AR } from "./ar.js";
import { translateWith } from "./translator.js";
import { setAutoTranslation } from "./autoTranslate.js";

afterEach(() => { setAutoTranslation(null); document.body.innerHTML = ""; });

describe("translator", () => {
  it("matches exact strings and keeps surrounding whitespace", () => {
    expect(translateWith(AR, "  Submit Project ")).toBe("  تقديم مشروع ");
  });
  it("fills ${} placeholders, including empty ones", () => {
    expect(translateWith(AR, "Deleted: Hack A")).toBe("تم الحذف: Hack A");
    expect(translateWith(AR, "1 organizer: Me")).toBe("1 منظّم: Me");
  });
  it("returns null for unknown text (user data stays untouched)", () => {
    expect(translateWith(AR, "My Cool Project")).toBeNull();
  });
});

describe("auto translation of the page", () => {
  it("translates existing + later-added content, then restores English", async () => {
    document.body.innerHTML = `<button id="b">Submit Project</button><input id="i" placeholder="Enter your email">`;
    setAutoTranslation(AR);
    expect(document.getElementById("b").textContent).toBe("تقديم مشروع");
    expect(document.getElementById("i").placeholder).toBe("أدخل بريدك الإلكتروني");
    const p = document.createElement("p"); p.textContent = "No notifications"; document.body.appendChild(p);
    await Promise.resolve();
    expect(p.textContent).toBe("لا توجد إشعارات");
    setAutoTranslation(null);
    expect(document.getElementById("b").textContent).toBe("Submit Project");
    expect(document.getElementById("i").placeholder).toBe("Enter your email");
    expect(p.textContent).toBe("No notifications");
  });
});

import { FR } from "./fr.js";
describe("French", () => {
  it("covers every key that Arabic covers", () => {
    const missing = Object.keys(AR).filter((k) => !(k in FR));
    expect(missing).toEqual([]);
  });
  it("translates the page", () => {
    document.body.innerHTML = `<button>Submit Project</button>`;
    setAutoTranslation(FR);
    expect(document.body.textContent).toBe("Soumettre le projet");
  });
});
