import { writeFile } from 'node:fs/promises'
import { createApp } from '../app.js'

const { getOpenApiDocument } = createApp()
await writeFile(new URL('../openapi.json', import.meta.url), JSON.stringify(getOpenApiDocument(), null, 2))
