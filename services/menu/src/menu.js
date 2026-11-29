'use strict';

const crypto = require('node:crypto');
const {
  DeleteCommand, GetCommand, PutCommand, ScanCommand, UpdateCommand,
} = require('@aws-sdk/lib-dynamodb');
const { HttpError } = require('./errors');

/** Reads and writes of the cafe-menu table. */
function createMenuStore({ db, tables }) {
  /** Run a write that requires the item to exist, turning a failed check into 404. */
  async function onExisting(command) {
    try {
      return await db.send(command);
    } catch (err) {
      if (err.name === 'ConditionalCheckFailedException') {
        throw new HttpError(404, 'Menu item not found');
      }
      throw err;
    }
  }

  return {
    /** The whole menu, sorted by name. The table is small, so a scan is fine. */
    async list() {
      const items = [];
      let startKey;
      do {
        const page = await db.send(new ScanCommand({
          TableName: tables.menu,
          ExclusiveStartKey: startKey,
        }));
        items.push(...(page.Items ?? []));
        startKey = page.LastEvaluatedKey;
      } while (startKey);
      return items.sort((a, b) => a.name.localeCompare(b.name));
    },

    /** One item, or 404. */
    async get(itemId) {
      const { Item } = await db.send(new GetCommand({ TableName: tables.menu, Key: { itemId } }));
      if (!Item) throw new HttpError(404, 'Menu item not found');
      return Item;
    },

    async create(fields) {
      const item = { itemId: crypto.randomUUID(), available: true, ...fields };
      await db.send(new PutCommand({
        TableName: tables.menu,
        Item: item,
        ConditionExpression: 'attribute_not_exists(itemId)',
      }));
      return item;
    },

    /** Change the given fields. Fields that were not sent keep their value. */
    async update(itemId, fields) {
      const names = Object.keys(fields);
      const { Attributes } = await onExisting(new UpdateCommand({
        TableName: tables.menu,
        Key: { itemId },
        UpdateExpression: `SET ${names.map((n) => `#${n} = :${n}`).join(', ')}`,
        ConditionExpression: 'attribute_exists(itemId)',
        ExpressionAttributeNames: Object.fromEntries(names.map((n) => [`#${n}`, n])),
        ExpressionAttributeValues: Object.fromEntries(names.map((n) => [`:${n}`, fields[n]])),
        ReturnValues: 'ALL_NEW',
      }));
      return Attributes;
    },

    async remove(itemId) {
      await onExisting(new DeleteCommand({
        TableName: tables.menu,
        Key: { itemId },
        ConditionExpression: 'attribute_exists(itemId)',
      }));
    },
  };
}

module.exports = { createMenuStore };
