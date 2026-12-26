/** The part of JSON Schema that the protocol uses. */
export type JsonSchema = {
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'null' | 'object' | 'array'
  enum?: readonly (string | number | boolean)[]
  anyOf?: readonly JsonSchema[]
  minimum?: number
  minLength?: number
  maxLength?: number
  items?: JsonSchema
  minItems?: number
  maxItems?: number
  properties?: Readonly<Record<string, JsonSchema>>
  required?: readonly string[]
  additionalProperties?: JsonSchema
}

declare const type: unique symbol

/** A JSON Schema that knows the TypeScript type of the values it accepts. */
export type Schema<T> = JsonSchema & { readonly [type]?: T }
export type Infer<S> = S extends { readonly [type]?: infer T } ? Exclude<T, undefined> : never

type Fields = Readonly<Record<string, Schema<unknown>>>
type Flat<T> = { [K in keyof T]: T[K] }
type ObjectOf<R extends Fields, O extends Fields> = Flat<
  { [K in keyof R]: Infer<R[K]> } & { [K in keyof O]?: Infer<O[K]> | undefined }
>
type Limits = Pick<JsonSchema, 'minLength' | 'maxLength'>

export const text = (limits: Limits = {}): Schema<string> => ({ type: 'string', ...limits })
export const number = (): Schema<number> => ({ type: 'number' })
export const count = (): Schema<number> => ({ type: 'integer', minimum: 0 })
export const flag = (): Schema<boolean> => ({ type: 'boolean' })
export const oneOf = <const T extends string | number | boolean>(...values: T[]): Schema<T> => ({ enum: values })
export const list = <T>(items: Schema<T>, limits: Pick<JsonSchema, 'minItems' | 'maxItems'> = {}): Schema<T[]> => ({
  type: 'array',
  items,
  ...limits,
})
export const mapOf = <T>(values: Schema<T>): Schema<Record<string, T>> => ({
  type: 'object',
  additionalProperties: values,
})
export const nullable = <T>(schema: Schema<T>): Schema<T | null> => ({ anyOf: [schema, { type: 'null' }] })
export const anyOf = <const S extends readonly Schema<unknown>[]>(...schemas: S): Schema<Infer<S[number]>> => ({
  anyOf: schemas,
})

/** An object with the `required` fields and any of the `optional` ones. Fields it does not name are allowed. */
export const object = <R extends Fields, O extends Fields = Record<never, never>>(
  required: R,
  optional?: O,
): Schema<ObjectOf<R, O>> => ({
  type: 'object',
  properties: { ...required, ...optional },
  required: Object.keys(required),
})

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const hasType = (type: NonNullable<JsonSchema['type']>, value: unknown): boolean => {
  if (type === 'null') return value === null
  if (type === 'array') return Array.isArray(value)
  if (type === 'object') return isObject(value)
  if (type === 'integer') return Number.isInteger(value)
  if (type === 'number') return Number.isFinite(value)
  return typeof value === type
}

/** Where `value` does not fit `schema`, one text for each place. Empty when it fits. */
export const problemsOf = (schema: JsonSchema, value: unknown, at = '$'): string[] => {
  if (schema.anyOf) {
    const tries = schema.anyOf.map((option) => problemsOf(option, value, at))
    if (tries.some((problems) => problems.length === 0)) return []
    return [`${at} fits none of ${tries.length} forms: ${tries.map((problems) => problems[0]).join('; ')}`]
  }
  if (schema.enum) {
    return schema.enum.some((option) => option === value) ? [] : [`${at} must be one of ${schema.enum.join(', ')}`]
  }
  if (schema.type && !hasType(schema.type, value)) return [`${at} must be ${schema.type}`]
  const problems: string[] = []
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) {
    problems.push(`${at} must be ${schema.minimum} or more`)
  }
  if (typeof value === 'string') {
    if (value.length < (schema.minLength ?? 0)) problems.push(`${at} is too short`)
    if (value.length > (schema.maxLength ?? Infinity)) problems.push(`${at} is too long`)
  }
  if (Array.isArray(value)) {
    if (value.length < (schema.minItems ?? 0)) problems.push(`${at} has too few items`)
    if (value.length > (schema.maxItems ?? Infinity)) problems.push(`${at} has too many items`)
    const { items } = schema
    if (items) problems.push(...value.flatMap((item, index) => problemsOf(items, item, `${at}[${index}]`)))
  }
  if (isObject(value)) {
    for (const name of schema.required ?? []) {
      if (value[name] === undefined) problems.push(`${at}.${name} is missing`)
    }
    for (const [name, item] of Object.entries(value)) {
      const field = schema.properties?.[name] ?? schema.additionalProperties
      if (field && item !== undefined) problems.push(...problemsOf(field, item, `${at}.${name}`))
    }
  }
  return problems
}
