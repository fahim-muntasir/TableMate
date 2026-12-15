import type { Metadata } from 'next';
import { CartView } from '../../components/cart/cart-view';

export const metadata: Metadata = {
  title: 'Your cart · TableMate',
  description:
    'Review the dishes in your TableMate cart, adjust quantities, and see the restaurant total.',
};

export default function CartPage() {
  return <CartView />;
}
