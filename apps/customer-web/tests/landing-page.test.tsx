import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LandingPage } from '../components/landing-page';
import type { MenuListData } from '@tablemate/contracts';
import {
  borhaniFixture,
  doiFixture,
  kacchiFixture,
  menuFixture,
  restaurantFixture,
  samosaFixture,
} from './fixtures';

// Monday 12:30 in Asia/Dhaka.
const OPEN_NOW = new Date('2026-12-14T06:30:00.000Z');
// Sunday 23:00 in Asia/Dhaka.
const CLOSED_NOW = new Date('2026-12-13T17:00:00.000Z');

function renderPage(menu: MenuListData = menuFixture, now = OPEN_NOW) {
  return render(
    <LandingPage
      restaurant={restaurantFixture}
      menu={menu}
      now={now}
    />,
  );
}

describe('LandingPage', () => {
  it('renders the restaurant identity, menu sections, and prices', () => {
    const { container } = renderPage();

    expect(
      screen.getByRole('heading', { level: 1, name: 'TableMate Bistro' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Modern Bangladeshi comfort food, cooked to order.'),
    ).toBeInTheDocument();

    const sections = Array.from(
      container.querySelectorAll('section[id^="category-"]'),
    ).map((section) => section.id);
    expect(sections).toEqual([
      'category-starters',
      'category-mains',
      'category-desserts',
      'category-drinks',
    ]);

    expect(screen.getByRole('heading', { name: 'Starters' })).toBeInTheDocument();
    expect(screen.getByText('BDT 150.00')).toBeInTheDocument();
    expect(screen.getByText('BDT 550.00')).toBeInTheDocument();
  });

  it('links to every category that has items', () => {
    renderPage();

    const nav = screen.getByRole('navigation', { name: 'Menu categories' });
    const links = within(nav).getAllByRole('link');

    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '#category-starters',
      '#category-mains',
      '#category-desserts',
      '#category-drinks',
    ]);
    expect(
      within(nav).getByRole('link', { name: 'Jump to Mains' }),
    ).toBeInTheDocument();
  });

  it('marks unavailable items with text, not color alone', () => {
    renderPage();

    const unavailable = screen.getByRole('article', {
      name: 'Mutton Kacchi',
    });

    expect(within(unavailable).getByText('Currently unavailable')).toBeVisible();
    expect(within(unavailable).getByText('BDT 550.00')).toBeInTheDocument();

    const available = screen.getByRole('article', {
      name: 'Vegetable Samosa',
    });
    expect(within(available).getByText('Available')).toBeVisible();
  });

  it('shows the open state for the restaurant time zone', () => {
    renderPage(menuFixture, OPEN_NOW);
    expect(screen.getByText('Open now')).toBeInTheDocument();

    renderPage(menuFixture, CLOSED_NOW);
    expect(screen.getAllByText('Closed now').length).toBeGreaterThan(0);
  });

  it('renders agent-free content as text, never as HTML', () => {
    const malicious: MenuListData = {
      items: [
        {
          ...samosaFixture,
          name: '<script>alert(1)</script>',
          description: '<img src=x onerror=alert(1)>',
        },
      ],
      count: 1,
      truncated: false,
    };

    const { container } = renderPage(malicious);

    expect(
      screen.getByText('<script>alert(1)</script>'),
    ).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('shows an empty state when the menu has no items', () => {
    renderPage({ items: [], count: 0, truncated: false });

    expect(
      screen.getByRole('heading', { name: 'No menu items right now' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Menu categories' }),
    ).toBeNull();
  });

  it('announces a truncated menu', () => {
    renderPage({
      items: [samosaFixture, doiFixture, borhaniFixture],
      count: 40,
      truncated: true,
    });

    expect(screen.getByRole('status')).toHaveTextContent(
      'Showing the first 3 of 40 menu items.',
    );
  });

  it('offers entry points to the waiter chat and cart', () => {
    renderPage();

    expect(
      screen.getByRole('link', { name: 'Chat with the waiter' }),
    ).toHaveAttribute('href', '/chat');
    expect(screen.getByRole('link', { name: 'Chat' })).toHaveAttribute(
      'href',
      '/chat',
    );
    expect(screen.getByRole('link', { name: 'Cart' })).toHaveAttribute(
      'href',
      '/cart',
    );
    expect(screen.getByRole('link', { name: 'View cart' })).toHaveAttribute(
      'href',
      '/cart',
    );
  });

  it('renders the about section and the allergen disclaimer', () => {
    renderPage();

    expect(
      screen.getByRole('heading', { name: 'About TableMate Bistro' }),
    ).toBeInTheDocument();

    const footer = screen.getByRole('contentinfo');
    expect(
      within(footer).getByText(/Allergen information is illustrative/),
    ).toBeInTheDocument();
  });

  it('keeps section order stable when a category is missing', () => {
    const { container } = renderPage({
      items: [kacchiFixture, samosaFixture],
      count: 2,
      truncated: false,
    });

    const sections = Array.from(
      container.querySelectorAll('section[id^="category-"]'),
    ).map((section) => section.id);
    expect(sections).toEqual(['category-starters', 'category-mains']);
  });
});
