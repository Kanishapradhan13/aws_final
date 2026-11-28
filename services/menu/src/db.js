'use strict';

const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient } = require('@aws-sdk/lib-dynamodb');

/** Create a DynamoDB document client. The endpoint is only set for local runs. */
function createDb({ region, dynamoEndpoint }) {
  const client = new DynamoDBClient({
    region,
    ...(dynamoEndpoint && { endpoint: dynamoEndpoint }),
  });
  return DynamoDBDocumentClient.from(client, {
    marshallOptions: { removeUndefinedValues: true },
  });
}

module.exports = { createDb };
