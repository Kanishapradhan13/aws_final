'use strict';

/** Read all configuration from environment variables. */
function loadConfig(env = process.env) {
  const authMode = env.AUTH_MODE === 'local' ? 'local' : 'jwt';

  // Local auth trusts request headers, so it must never run inside ECS.
  if (authMode === 'local' && env.ECS_CONTAINER_METADATA_URI_V4) {
    throw new Error('AUTH_MODE=local is not allowed on ECS');
  }

  return {
    port: Number(env.PORT || 3000),
    region: env.AWS_REGION || 'us-east-1',
    dynamoEndpoint: env.DYNAMODB_ENDPOINT || undefined,
    tables: {
      menu: env.MENU_TABLE || 'cafe-menu',
      orders: env.ORDERS_TABLE || 'cafe-orders',
      connections: env.CONNECTIONS_TABLE || 'cafe-connections',
      summaries: env.SUMMARIES_TABLE || 'cafe-summaries',
    },
    staffGroup: env.STAFF_GROUP || 'staff',
    // Empty outside AWS, which switches photo upload off.
    imagesBucket: env.IMAGES_BUCKET || undefined,
    authMode,
  };
}

module.exports = { loadConfig };
