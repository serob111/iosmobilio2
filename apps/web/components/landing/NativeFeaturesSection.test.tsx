// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../messages/en.json";
import { NativeFeaturesSection } from "./NativeFeaturesSection";

describe("NativeFeaturesSection", () => {
  it("renders the approved catalog and only two coming-soon badges", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <NativeFeaturesSection />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("heading", { name: "Native features. One switch each." })).toBeVisible();
    expect(screen.getAllByRole("article")).toHaveLength(10);
    const soonBadges = screen.getAllByText("Soon");
    expect(soonBadges).toHaveLength(2);
    for (const badge of soonBadges) {
      expect(badge).toHaveClass("bg-neutral-bg", "text-slate");
    }
    expect(screen.getByText("Campaigns, automations and abandoned-cart reminders.")).toBeVisible();
    expect(screen.getByRole("heading", { name: "In-app purchases" })).toBeVisible();
    expect(screen.getByText("Sell digital goods through the App Store.")).toBeVisible();
    expect(screen.getByText("Earn from AdMob banners in your app.")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Ads" })).toBeVisible();
  });
});
