// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import ru from "../../messages/ru.json";
import { RoadmapSection } from "@/components/roadmap/RoadmapSection";
import { Footer } from "@/components/ui/Footer";
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a> }));
describe("Roadmap", () => {
  it.each([["en", en], ["ru", ru]] as const)("renders all approved cards and footer navigation in %s", (locale, messages) => {
    render(<NextIntlClientProvider locale={locale} messages={messages}><RoadmapSection page /><Footer /></NextIntlClientProvider>);
    expect(screen.getByRole("heading", { level: 1, name: messages.roadmap.title })).toBeVisible();
    expect(screen.getAllByRole("article")).toHaveLength(10);
    for (const item of Object.values(messages.roadmap.items)) {
      expect(screen.getByRole("heading", { name: item.name })).toBeVisible();
      expect(screen.getByText(item.description)).toBeVisible();
    }
    expect(screen.getByRole("link", { name: messages.roadmap.notify })).toHaveAttribute("href", "/roadmap#notify");
    expect(screen.getByRole("link", { name: messages.landing.footer.roadmap })).toHaveAttribute("href", "/roadmap");
  });
});
