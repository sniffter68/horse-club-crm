const { notificationEvents } = require('../dist/settings/notification-rules');

const silentNotificationSettings = {
  clubNotificationSettings: { findUnique: async () => ({
    eventRules: Object.fromEntries(notificationEvents.map(event => [event, { enabled: false, channel: 'VK' }])),
  }) },
};

function notificationClaims(hasNotification) {
  const keys = new Set();
  return {
    clubNotificationDispatch: {
      createMany: async ({ data }) => {
        if (hasNotification ? hasNotification(data.key) : keys.has(data.key)) return { count: 0 };
        keys.add(data.key);
        return { count: 1 };
      },
    },
  };
}

module.exports = { silentNotificationSettings, notificationClaims };
