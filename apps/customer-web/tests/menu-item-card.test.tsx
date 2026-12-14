import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MenuItemCard } from '../components/menu-item-card';
import { kacchiFixture, samosaFixture } from './fixtures';

describe('MenuItemCard', () => {
  it('shows the price, description, and availability', () => {
    render(<MenuItemCard item={samosaFixture} />);

    const card = screen.getByRole('article', { name: 'Vegetable Samosa' });
    expect(within(card).getByText('BDT 150.00')).toBeInTheDocument();
    expect(
      within(card).getByText(
        'Crisp pastry filled with spiced potato and green peas.',
      ),
    ).toBeInTheDocument();
    expect(within(card).getByText('Available')).toBeInTheDocument();
    expect(within(card).getByText('Vegetarian')).toBeInTheDocument();
  });

  it('lists ingredients and allergens', () => {
    render(<MenuItemCard item={samosaFixture} />);

    expect(screen.getByText(/potato, green peas/)).toBeInTheDocument();
    expect(screen.getByText(/Gluten/)).toBeInTheDocument();
  });

  it('says when no allergens are listed and marks a spicy dish', () => {
    render(<MenuItemCard item={kacchiFixture} />);

    expect(screen.getByText('Currently unavailable')).toBeInTheDocument();
    expect(screen.getByText('Spicy')).toBeInTheDocument();
    expect(screen.getByText(/None listed/)).toBeInTheDocument();
  });
});
