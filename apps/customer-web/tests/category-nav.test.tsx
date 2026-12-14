import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CategoryNav } from '../components/category-nav';
import type { MenuGroup } from '../lib/menu/categories';

const groups: readonly MenuGroup[] = [
  { id: 'mains', label: 'Mains', items: [] },
  { id: 'drinks', label: 'Drinks', items: [] },
];

describe('CategoryNav', () => {
  it('renders only the groups it is given', () => {
    render(<CategoryNav groups={groups} />);

    const nav = screen.getByRole('navigation', { name: 'Menu categories' });
    expect(within(nav).getAllByRole('link')).toHaveLength(2);
    expect(within(nav).queryByRole('link', { name: /Starters/ })).toBeNull();
  });

  it('renders nothing without groups', () => {
    const { container } = render(<CategoryNav groups={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
