import { CollectionConfig } from 'payload'

/**
 * Processed ClearGateway webhook event ids. ClearGateway's delivery is at-least-once and may be
 * out of order, so the webhook route checks this table before acting on an event and inserts a
 * row once it has. Minimal internal-bookkeeping collection, modeled on OrderCounters.ts — hidden
 * from the main nav but still admin-visible/queryable if support needs to check what was received.
 */
export const ClearGatewayWebhookEvents: CollectionConfig = {
  slug: 'cleargateway_webhook_events',
  admin: {
    hidden: true,
    useAsTitle: 'eventId',
  },
  access: {
    read: ({ req }) => req.user?.role === 'admin',
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  fields: [
    {
      name: 'eventId',
      type: 'text',
      required: true,
      unique: true,
      index: true,
    },
    {
      name: 'type',
      type: 'text',
    },
    {
      name: 'receivedAt',
      type: 'date',
      defaultValue: () => new Date().toISOString(),
    },
  ],
}
