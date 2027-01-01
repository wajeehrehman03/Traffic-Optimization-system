// Thin GraphQL layer over the Amplify Data models (AppSync, IAM auth from the API function) - KAN-174.
// Writes go through AppSync mutations so the dashboard's real-time subscriptions see them (mutations return every
// field: a subscription payload only carries what the mutation selected, missing required fields null it). Conditions make
// create-if-absent and state transitions atomic (AppSync returns ConditionalCheckFailedException otherwise).
// JSON fields are sent as strings (AWSJSON) and parsed back; datetimes are ISO strings in the database and come
// back to the routes as Timestamp-like objects ({ toMillis, toDate }) so route and report code stays unchanged.

import { MODELS, MODEL_FIELDS, decodeItem, timestamp } from "@tos/shared/models";

export { MODELS, timestamp };
const spec = Object.fromEntries(Object.entries(MODEL_FIELDS).map(([m, fields]) => [m, {
  fields, selection: ["id", ...fields.map((f) => f.name), "createdAt", "updatedAt"].filter((v, i, a) => a.indexOf(v) === i).join(" ") }]));

const toIso = (v) => (v == null ? v : typeof v === "number" ? new Date(v).toISOString() : v.toMillis ? new Date(v.toMillis()).toISOString()
  : v instanceof Date ? v.toISOString() : v);

// Database item -> object for the routes (JSON parsed, datetimes as Timestamp-like).
export function decode(model, item) {
  if (!item) return null;
  const { location, ...out } = decodeItem(model, item);          // routes add `location` themselves where needed
  return out;
}

// Object from the store -> GraphQL input (only schema fields, JSON stringified, datetimes ISO).
export function encode(model, obj) {
  const input = {};
  if (obj.id !== undefined) input.id = obj.id;
  for (const f of spec[model].fields) {
    if (!(f.name in obj)) continue;
    const v = obj[f.name];
    input[f.name] = f.json ? (v == null ? null : JSON.stringify(v)) : f.time ? toIso(v) : v;
  }
  return input;
}

export const isConditionFailure = (errors) => (errors || []).some((e) => /ConditionalCheckFailed/.test(`${e.errorType} ${e.message}`));

// `graphql(query, variables)` resolves to { data, errors } (Amplify client.graphql in the function, a fake in tests).
export function amplifyData(graphql) {
  const run = async (query, variables) => {
    const res = await graphql(query, variables);
    return { data: res?.data, errors: res?.errors };
  };
  const must = (r, what) => {
    if (r.errors?.length) throw Object.assign(new Error(`${what}: ${r.errors[0].message}`), { errors: r.errors });
    return r.data;
  };
  return {
    async get(model, id) {
      const r = await run(`query G($id: ID!) { get${model}(id: $id) { ${spec[model].selection} } }`, { id });
      return decode(model, must(r, `get${model}`)[`get${model}`]);
    },
    // Returns true when written, false when the condition failed (e.g. the id already exists).
    async create(model, obj, condition) {
      const r = await run(`mutation C($input: Create${model}Input!, $condition: Model${model}ConditionInput) { create${model}(input: $input, condition: $condition) { ${spec[model].selection} } }`,
        { input: encode(model, obj), condition: condition ?? null });
      if (isConditionFailure(r.errors)) return false;
      must(r, `create${model}`);
      return true;
    },
    async update(model, obj, condition) {
      const r = await run(`mutation U($input: Update${model}Input!, $condition: Model${model}ConditionInput) { update${model}(input: $input, condition: $condition) { ${spec[model].selection} } }`,
        { input: encode(model, obj), condition: condition ?? null });
      if (isConditionFailure(r.errors)) return false;
      must(r, `update${model}`);
      return true;
    },
    // Create or merge: create when the id is new (built-in attribute_not_exists check), update otherwise.
    async put(model, obj) {
      if (await this.create(model, obj)) return true;
      return this.update(model, obj);
    },
    async remove(model, id) {
      must(await run(`mutation D($input: Delete${model}Input!) { delete${model}(input: $input) { ${spec[model].selection} } }`, { input: { id } }), `delete${model}`);
    },
    // Index query (queryField from the schema) with a sort-key condition; follows nextToken up to `max` items.
    async query(model, queryField, args, { max = 10_000, sortDirection = "ASC", filter } = {}) {
      const vars = Object.keys(args).map((k) => `$${k}: ${args[k]?.type || "String"}`).join(", ");
      const call = Object.keys(args).map((k) => `${k}: $${k}`).join(", ");
      const q = `query Q(${vars}${vars ? ", " : ""}$limit: Int, $nextToken: String, $sortDirection: ModelSortDirection, $filter: Model${model}FilterInput) {
        ${queryField}(${call}${call ? ", " : ""}limit: $limit, nextToken: $nextToken, sortDirection: $sortDirection, filter: $filter) { items { ${spec[model].selection} } nextToken } }`;
      const values = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, v?.value ?? v]));
      const items = [];
      let nextToken = null;
      do {
        const r = await run(q, { ...values, limit: Math.min(1000, max - items.length), nextToken, sortDirection, filter: filter ?? null });
        const page = must(r, queryField)[queryField];
        items.push(...page.items.map((i) => decode(model, i)));
        nextToken = page.nextToken;
      } while (nextToken && items.length < max);
      return { items, nextToken };
    },
    async list(model, { filter, max = 10_000 } = {}) {
      const q = `query L($limit: Int, $nextToken: String, $filter: Model${model}FilterInput) { list${model}s(limit: $limit, nextToken: $nextToken, filter: $filter) { items { ${spec[model].selection} } nextToken } }`;
      const items = [];
      let nextToken = null;
      do {
        const r = await run(q, { limit: 1000, nextToken, filter: filter ?? null });
        const page = must(r, `list${model}s`)[`list${model}s`];
        items.push(...page.items.map((i) => decode(model, i)));
        nextToken = page.nextToken;
      } while (nextToken && items.length < max);
      return items;
    },
  };
}

// Sort-key condition for [fromMs, toMs): AppSync offers "between" (inclusive), so the end is moved back 1 ms.
export const range = (fromMs, toMs) => ({ type: "ModelStringKeyConditionInput", value: { between: [new Date(fromMs).toISOString(), new Date(toMs - 1).toISOString()] } });
export const key = (value) => ({ type: "String!", value });
