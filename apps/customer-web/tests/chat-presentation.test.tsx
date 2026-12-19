import type {
  FoodCardData,
  FoodDetailData,
  PresentationBlock,
} from '@tablemate/contracts';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChatPresentation } from '../components/chat/chat-presentation';

const samosaCard: FoodCardData = {
  menuItemId: 'vegetable_samosa',
  name: 'Vegetable Samosa',
  description: 'Crisp pastry filled with spiced potato and green peas.',
  priceCents: 15_000,
  currency: 'BDT',
  available: true,
  isVegetarian: true,
  isSpicy: false,
  dietaryTags: ['vegetarian', 'halal'],
  allergens: ['gluten'],
};

const samosaDetail: FoodDetailData = {
  ...samosaCard,
  ingredients: ['potato', 'green peas', 'wheat flour', 'cumin'],
  preferenceTags: ['light'],
};

const unavailableCard: FoodCardData = {
  menuItemId: 'mutton_kacchi',
  name: 'Mutton Kacchi',
  description: 'Slow-cooked mutton and rice.',
  priceCents: 55_000,
  currency: 'BDT',
  available: false,
  isVegetarian: false,
  isSpicy: true,
  dietaryTags: ['halal'],
  allergens: [],
};

describe('ChatPresentation', () => {
  it('renders menu collections as a responsive food-card grid with backend values', () => {
    const onViewDetails = vi.fn();
    render(
      <ChatPresentation
        blocks={[
          {
            type: 'menu_collection',
            title: 'Starters menu',
            category: 'starters',
            items: [samosaCard],
            truncated: true,
          },
        ]}
        onAddToCart={vi.fn()}
        onSuggestedReply={undefined}
      />,
    );

    const section = screen.getByRole('region', { name: 'Starters menu' });
    expect(within(section).getByText('Vegetable Samosa')).toBeInTheDocument();
    expect(within(section).getByText('BDT 150.00')).toBeInTheDocument();
    expect(within(section).getByText('Vegetarian')).toBeInTheDocument();
    expect(within(section).getByText('Halal')).toBeInTheDocument();
    expect(within(section).getByText(/Showing the first 1 dishes/))
      .toBeInTheDocument();
    expect(section.querySelector('.grid-cols-2')).not.toBeNull();
    expect(onViewDetails).not.toHaveBeenCalled();
  });

  it('renders food detail blocks with ingredients, allergens, and preference notes', () => {
    const onAddToCart = vi.fn();
    render(
      <ChatPresentation
        blocks={[{ type: 'food_detail', item: samosaDetail }]}
        onAddToCart={onAddToCart}
      />,
    );

    const panel = screen.getByRole('region', { name: 'Vegetable Samosa' });
    expect(within(panel).getByText(/potato, green peas/)).toBeInTheDocument();
    expect(within(panel).getByText(/Gluten/)).toBeInTheDocument();
    expect(within(panel).getByText(/Light/)).toBeInTheDocument();
    expect(
      within(panel).getByText(/not a safety guarantee/i),
    ).toBeInTheDocument();

    fireEvent.click(
      within(panel).getByRole('button', {
        name: 'Add Vegetable Samosa to cart',
      }),
    );
    expect(onAddToCart).toHaveBeenCalledWith('vegetable_samosa');
  });

  it('disables add-to-cart for unavailable dishes', () => {
    render(
      <ChatPresentation
        blocks={[
          {
            type: 'food_cards',
            title: 'Matching dishes',
            items: [unavailableCard],
            truncated: false,
          },
        ]}
        onAddToCart={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Mutton Kacchi is unavailable' }),
    ).toBeDisabled();
    expect(screen.getByText('Currently unavailable')).toBeInTheDocument();
  });

  it('renders notices, text blocks, and hostile text as plain text', () => {
    const blocks: readonly PresentationBlock[] = [
      { type: 'text', text: '<script>alert(1)</script>' },
      {
        type: 'notice',
        tone: 'warning',
        title: 'Allergens',
        text: '<img src=x onerror=alert(1)>',
      },
    ];
    const { container } = render(<ChatPresentation blocks={blocks} />);

    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(
      screen.getByText('<img src=x onerror=alert(1)>'),
    ).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('Allergens');
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('only clicks suggested replies to fill the composer and respects disabled state', () => {
    const onSuggestedReply = vi.fn();
    const blocks: readonly PresentationBlock[] = [
      {
        type: 'suggested_replies',
        choices: [
          { label: 'Show starters', message: 'Show me the starters.' },
        ],
      },
    ];
    const { rerender } = render(
      <ChatPresentation blocks={blocks} onSuggestedReply={onSuggestedReply} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show starters' }));
    expect(onSuggestedReply).toHaveBeenCalledWith('Show me the starters.');

    rerender(
      <ChatPresentation
        blocks={blocks}
        onSuggestedReply={onSuggestedReply}
        suggestionsDisabled
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Show starters' }),
    ).toBeDisabled();
  });

  it('falls back to a placeholder when an image is absent or fails to load', () => {
    render(
      <ChatPresentation
        blocks={[
          {
            type: 'food_cards',
            title: 'Matching dishes',
            items: [
              { ...samosaCard, image: null },
              {
                ...samosaCard,
                menuItemId: 'chicken_biryani',
                name: 'Chicken Biryani',
                image: { src: '/images/biryani.jpg', alt: 'Chicken Biryani' },
              },
            ],
            truncated: false,
          },
        ]}
      />,
    );

    expect(
      screen.getByRole('img', { name: 'Vegetable Samosa image unavailable' }),
    ).toBeInTheDocument();

    const img = screen.getByAltText('Chicken Biryani');
    fireEvent.error(img);
    expect(screen.queryByAltText('Chicken Biryani')).toBeNull();
    expect(
      screen.getByRole('img', { name: 'Chicken Biryani image unavailable' }),
    ).toBeInTheDocument();
  });

  it('renders an accessible food detail dialog and closes it from the close button', () => {
    render(
      <ChatPresentation
        blocks={[
          {
            type: 'food_cards',
            title: 'Matching dishes',
            items: [samosaCard],
            truncated: false,
          },
        ]}
        onAddToCart={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'View details for Vegetable Samosa' }),
    );

    const dialog = screen.getByRole('dialog', { name: 'Vegetable Samosa' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByText('Gluten')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Close details' }),
    ).toHaveFocus();

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Close details' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
