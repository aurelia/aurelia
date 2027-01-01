# Response Types and Data Handling

The [default client](setting-up.md) returns a Fetch `Response`, even for a 404. Check `response.ok`, then decide how to read the body. The client doesn't deserialize it for you. Read the body once: after `response.json()` fails to parse a document, you can't go back and read the same body as text.

The examples use a browser app and sample endpoints under `/api`. Aurelia creates the services through dependency injection. If your client rejects HTTP errors, see [Error Response Handling](#error-response-handling).

## Response Type Detection

Use the format your API promises. If one endpoint can return several formats, inspect the media type without its parameters. A 204 has no body.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class ApiService {
  private http = resolve(IHttpClient);

  async fetchWithTypeDetection(url: string) {
    const response = await this.http.get(url);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    if (response.status === 204) return;

    const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (type === 'application/json' || type?.endsWith('+json')) {
      return response.json();
    }
    if (type?.startsWith('text/')) return response.text();
    if (type?.startsWith('image/') || type === 'application/octet-stream') {
      return response.blob();
    }
    return response.arrayBuffer();
  }
}
```

## JSON Responses

A type annotation doesn't check the server's data. Here the service checks the fields before returning a `User`. An HTML error page won't hide a 404 behind a JSON parse error.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

interface User {
  id: number;
  name: string;
  email: string;
}

function readUser(data: unknown): User {
  if (
    typeof data !== 'object' || data === null ||
    !('id' in data) || typeof data.id !== 'number' ||
    !('name' in data) || typeof data.name !== 'string' ||
    !('email' in data) || typeof data.email !== 'string'
  ) {
    throw new Error('Invalid user');
  }
  return { id: data.id, name: data.name, email: data.email };
}

export class UserService {
  private http = resolve(IHttpClient);

  async getUser(id: number) {
    const response = await this.http.get(`/api/users/${id}`);
    if (response.status === 404) throw new Error('User not found');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return readUser(await response.json());
  }

  async getUsers() {
    const response = await this.http.get('/api/users');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data: unknown = await response.json();
    if (!Array.isArray(data)) throw new Error('Expected an array');
    return data.map(readUser);
  }
}
```

## Binary Data (Images, Files, Documents)

This API supplies a simple quoted filename or none. The caller owns the object URL returned by `downloadImage`: call `URL.revokeObjectURL(url)` when the image is replaced or removed. For uploads, leave the multipart content type to the browser. See [Working with Forms and File Uploads](forms.md) for the RC.2 caveat about default headers.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class FileService {
  private http = resolve(IHttpClient);

  async downloadFile(fileId: string): Promise<{ blob: Blob; filename: string }> {
    const response = await this.http.get(`/api/files/${fileId}`);

    if (!response.ok) {
      throw new Error(`Failed to download file: HTTP ${response.status}`);
    }

    const blob = await response.blob();

    const disposition = response.headers.get('content-disposition');
    const filename = disposition?.match(/(?:^|;)\s*filename="([^"]+)"/i)?.[1] ?? `file-${fileId}`;

    return { blob, filename };
  }

  async downloadImage(imageId: string): Promise<string> {
    const response = await this.http.get(`/api/images/${imageId}`);

    if (!response.ok) {
      throw new Error(`Failed to download image: HTTP ${response.status}`);
    }

    const blob = await response.blob();

    // Create object URL for display
    return URL.createObjectURL(blob);
  }

  async uploadImage(file: File): Promise<{ id: string; url: string }> {
    const formData = new FormData();
    formData.append('image', file);

    const response = await this.http.post('/api/images', formData);

    if (!response.ok) {
      throw new Error(`Upload failed: HTTP ${response.status}`);
    }

    return response.json();
  }
}
```

## Text Responses

Handle plain text, HTML, CSV, and other text-based responses:

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class ContentService {
  private http = resolve(IHttpClient);

  async getPlainText(url: string): Promise<string> {
    const response = await this.http.get(url);

    if (!response.ok) {
      throw new Error(`Failed to fetch text: HTTP ${response.status}`);
    }

    return response.text();
  }

  async getHtmlContent(pageId: string): Promise<string> {
    const response = await this.http.get(`/api/pages/${pageId}`, {
      headers: { 'Accept': 'text/html' }
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch HTML: HTTP ${response.status}`);
    }

    return response.text();
  }

  async exportCsv(reportId: string): Promise<string> {
    const response = await this.http.get(`/api/reports/${reportId}/export`, {
      headers: { 'Accept': 'text/csv' }
    });

    if (!response.ok) {
      throw new Error(`Export failed: HTTP ${response.status}`);
    }

    return response.text();
  }
}
```

## ArrayBuffer for Raw Binary Data

Use ArrayBuffer for handling raw binary data that needs processing:

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class BinaryDataService {
  private http = resolve(IHttpClient);

  async getRawBinaryData(url: string): Promise<ArrayBuffer> {
    const response = await this.http.get(url);

    if (!response.ok) {
      throw new Error(`Failed to fetch binary data: HTTP ${response.status}`);
    }

    return response.arrayBuffer();
  }

  async processImageData(imageId: string): Promise<Uint8Array> {
    const response = await this.http.get(`/api/images/${imageId}/raw`);

    if (!response.ok) {
      throw new Error(`Failed to fetch image data: HTTP ${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    return new Uint8Array(arrayBuffer);
  }
}
```

## Streaming Responses

In this example, the server sends one JSON value per line in UTF-8. A single value can span several reads. Stop on malformed data or if the callback throws. The download example counts bytes but keeps the whole file in memory. Treat the total as optional: the server may omit `Content-Length`, or it may refer to a compressed representation. Only show a percentage if the length describes the bytes you're counting. On a cross-origin download the browser can hide `Content-Encoding`, so a missing header alone isn't proof. When in doubt, show bytes received.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class StreamingService {
  private http = resolve(IHttpClient);

  async processLargeDataset(datasetId: string, onChunk: (chunk: unknown) => void): Promise<void> {
    const response = await this.http.get(`/api/datasets/${datasetId}/stream`);

    if (!response.ok) {
      throw new Error(`Stream failed: HTTP ${response.status}`);
    }

    if (!response.body) {
      throw new Error('Response body is not readable');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) break;

        // Decode chunk and add to buffer
        buffer += decoder.decode(value, { stream: true });

        // Process complete lines
        const lines = buffer.split('\n');
        buffer = lines.pop() || ''; // Keep incomplete line in buffer

        for (const line of lines) {
          if (line.trim()) onChunk(JSON.parse(line));
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) onChunk(JSON.parse(buffer));
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
  }

  async downloadWithProgress(
    url: string,
    onProgress: (loaded: number, total?: number) => void
  ): Promise<Blob> {
    const response = await this.http.get(url);

    if (!response.ok) {
      throw new Error(`Download failed: HTTP ${response.status}`);
    }

    if (!response.body) {
      throw new Error('Response body is not readable');
    }

    const contentLength = response.headers.get('content-length');
    const total = contentLength && !response.headers.has('content-encoding')
      ? Number(contentLength)
      : undefined;

    const reader = response.body.getReader();
    const chunks: BlobPart[] = [];
    let loaded = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) break;

        chunks.push(value);
        loaded += value.length;

        onProgress(loaded, total);
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }

    return new Blob(chunks, { type: response.headers.get('content-type') ?? '' });
  }
}
```

## Response Transformation with Interceptors

If only one service needs the conversion, do it after reading the body there. For several callers, install a response interceptor **once** on their client. In this example `/api/legacy/user` returns a JSON object with `ID` and `Name` and doesn't redirect. The interceptor checks the original request URL, so a redirect to a sign-in page could make it try to parse HTML as JSON. Call `normalizeLegacyUser(http)` during setup with the app's `IHttpClient`, before adding any retry interceptor.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export function normalizeLegacyUser(http: IHttpClient) {
  http.configure(config => config.withInterceptor({
    async response(response, request) {
      if (!request || request.method !== 'GET' || response.status !== 200) return response;
      const url = new URL(request.url);
      if (url.origin !== location.origin || url.pathname !== '/api/legacy/user') return response;

      const { ID, Name } = await response.json();
      return new Response(JSON.stringify({ id: ID, name: Name }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }
  }));
}
```

Callers now read `id` and `name` from the JSON body. This creates a **new** response. It doesn't preserve the original URL or headers such as `ETag`. Don't copy the old content length onto the new body.

## Error Response Handling

If you want HTTP errors to reject, call `rejectErrorResponses()` on the client. A 404 then rejects with the actual `Response`. An abort or a failed connection can reject with something else.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export function configureErrors(http: IHttpClient) {
  http.configure(config => config.rejectErrorResponses());
}

export async function findUser(http: IHttpClient, id: number) {
  try {
    const response = await http.get(`/api/users/${id}`);
    return response.json();
  } catch (error) {
    if (error instanceof Response && error.status === 404) return null;
    throw error;
  }
}
```

Call `configureErrors(http)` once before using `findUser(http, id)`. Configuration affects other callers of that client too. `useStandardConfiguration()` already includes this rejection step. If you need a shared error handler, put its `responseError` hook **after** rejection in the [interceptor chain](interceptors.md).

For an API that sends a short explanation, keep the HTTP status even when you can't read the message. This alternative uses the **default client**, without `configureErrors`. A successful GET returns a text notice. An error can be plain text or JSON with a `message` or `detail` field.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export async function loadNotice(http: IHttpClient) {
  const response = await http.get('/api/notice');
  const { status } = response;
  if (response.ok) return { status, message: await response.text() };

  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  let message = '';
  try {
    if (type === 'text/plain') {
      message = await response.text();
    } else if (type === 'application/json' || type?.endsWith('+json')) {
      const body: unknown = await response.json();
      if (body && typeof body === 'object') {
        if ('message' in body && typeof body.message === 'string') message = body.message;
        else if ('detail' in body && typeof body.detail === 'string') message = body.detail;
      }
    }
  } catch {
    // The error body was unreadable. Don't try a second read.
  }
  return { status, message: message.trim() || `HTTP ${status}` };
}
```

Try a 503 with `Retry later` as `text/plain`, then with an empty body or malformed JSON. The status stays 503; only the message changes. A connection failure before the response still rejects `loadNotice`. Only display messages intended for users, and render them as text, not HTML.

## Best Practices

### Content-Type Validation

`Accept` tells the server what you want. If the format matters, inspect the returned `Content-Type` too. A successful response might be an HTML sign-in page rather than JSON.

### Memory Management

A `Blob` holds the entire download. For incremental processing, consume the stream and release the reader as in [Streaming Responses](#streaming-responses).

### Type Safety

Use `unknown` at a boundary you don't trust. Check the shape of the parsed data as in [JSON Responses](#json-responses) before relying on its fields.

### Error Boundaries

Handle failures where you can recover or show a useful message. Don't label every `TypeError` a connection failure: reading a body that's already been consumed can throw one too.
