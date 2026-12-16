// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { http, HttpResponse } from "msw";
import { server } from "../mocks/server";
import en from "../../messages/en.json";
import ru from "../../messages/ru.json";
import { WaitlistForm } from "@/components/roadmap/WaitlistForm";
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
function setup(locale: "en" | "ru" = "en") {
  const messages = locale === "en" ? en : ru;
  render(<NextIntlClientProvider locale={locale} messages={messages}><WaitlistForm /></NextIntlClientProvider>);
  return messages.roadmap;
}
describe("Waitlist form", () => {
  it.each(["en", "ru"] as const)("submits a normalized email and optional interests in %s", async (locale) => {
    let body: unknown;
    server.use(http.post("http://localhost:3011/waitlist", async ({ request }) => { body = await request.json(); return HttpResponse.json({ accepted: true }, { status: 202 }); }));
    const t = setup(locale);
    await userEvent.type(screen.getByLabelText("Email"), "PERSON@Example.com");
    await userEvent.click(screen.getByLabelText(t.items.android.name));
    await userEvent.click(screen.getByRole("button", { name: t.notify }));
    expect(await screen.findByRole("status")).toHaveTextContent(t.form.success);
    expect(body).toEqual({ email: "person@example.com", interests: ["android"], locale });
  });
  it("rejects an invalid email without submitting", async () => {
    const t = setup();
    await userEvent.type(screen.getByLabelText("Email"), "invalid");
    await userEvent.click(screen.getByRole("button", { name: t.notify }));
    expect(screen.getByRole("alert")).toHaveTextContent(t.form.invalid);
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
  });
  it.each([400, 429, 503])("shows a useful error for HTTP %s and allows retry", async (status) => {
    server.use(http.post("http://localhost:3011/waitlist", () => HttpResponse.json({}, { status })));
    const t = setup();
    await userEvent.type(screen.getByLabelText("Email"), "person@example.com");
    await userEvent.click(screen.getByRole("button", { name: t.notify }));
    expect(await screen.findByRole("alert")).toHaveTextContent(status === 400 ? t.form.invalid : status === 429 ? t.form.rateLimit : t.form.unavailable);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    server.use(http.post("http://localhost:3011/waitlist", async ({ request }) => {
      expect(await request.json()).toMatchObject({ interests: [] });
      return HttpResponse.json({ accepted: true }, { status: 202 });
    }));
    await userEvent.click(screen.getByRole("button", { name: t.notify }));
    expect(await screen.findByRole("status")).toHaveTextContent(t.form.success);
  });
  it("does not claim success on a network failure", async () => {
    server.use(http.post("http://localhost:3011/waitlist", () => HttpResponse.error()));
    const t = setup();
    await userEvent.type(screen.getByLabelText("Email"), "person@example.com");
    await userEvent.click(screen.getByRole("button", { name: t.notify }));
    expect(await screen.findByRole("alert")).toHaveTextContent(t.form.unavailable);
  });
});
