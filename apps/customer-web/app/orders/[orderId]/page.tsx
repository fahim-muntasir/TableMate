import type { Metadata } from 'next';
import { OrderDetailsView } from '../../../components/order/order-details-view';

export const metadata: Metadata = {
  title: 'Order details · TableMate',
  description: 'Read the current status of a TableMate order.',
};

export default async function OrderDetailsPage({
  params,
}: {
  readonly params: Promise<{ readonly orderId: string }>;
}) {
  const { orderId } = await params;

  return <OrderDetailsView orderId={orderId} />;
}
