# Working with Forms and File Uploads

Pass the body itself as the second argument to `http.post(url, body, options)`. For a form with files, use `FormData`. Don't set `Content-Type` yourself: the browser needs to include the multipart boundary. On RC.2, even a **default** JSON content type on the client can replace the correct header for both `FormData` and `URLSearchParams`. Leave that default off and set headers on individual requests instead.

These examples use the [default client](setting-up.md) in a browser app. Let Aurelia create the services through dependency injection. The paths and field names belong to the example server. HTTP errors resolve to a `Response` unless you configure rejection. Where you see `response.json()`, the endpoint returns JSON on success; skip that call for an empty response such as 204.

## Form Data Submission

### Basic Form Submission with FormData

`new FormData(formElement)` reads named controls, not your view-model properties. It skips disabled inputs. Alternatively, build the body field by field. This server expects repeated `tags[]` fields for an array of tags. See [Form Validation Integration](#form-validation-integration) for the submit handler.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class FormService {
  private http = resolve(IHttpClient);

  async submitForm(formElement: HTMLFormElement) {
    const formData = new FormData(formElement);
    const response = await this.http.post('/api/forms/submit', formData);

    if (!response.ok) {
      throw new Error(`Form submission failed: HTTP ${response.status}`);
    }

    return response.json();
  }

  async submitFormData(data: Record<string, string | number | boolean | Blob | string[]>) {
    const formData = new FormData();

    for (const [key, value] of Object.entries(data)) {
      if (Array.isArray(value)) {
        value.forEach(item => formData.append(`${key}[]`, item));
      } else {
        formData.append(key, value instanceof Blob ? value : String(value));
      }
    }

    const response = await this.http.post('/api/forms/data', formData);

    if (!response.ok) {
      throw new Error(`Form submission failed: HTTP ${response.status}`);
    }

    return response.json();
  }
}
```

### URL-Encoded Form Submission

For text fields, pass a `URLSearchParams` body. The browser supplies `application/x-www-form-urlencoded` and escapes the values. For example, `A+B` is sent as `A%2BB`.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class UrlEncodedFormService {
  private http = resolve(IHttpClient);

  async submitUrlEncodedForm(data: Record<string, string>) {
    const response = await this.http.post('/api/forms/urlencoded', new URLSearchParams(data));

    if (!response.ok) {
      throw new Error(`Form submission failed: HTTP ${response.status}`);
    }

    return response.json();
  }
}
```

## File Upload Operations

### Single File Upload

Pass the file itself to `append`. This API also wants separate name and MIME type fields. The response includes a `url`, even when you upload a profile image.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class FileUploadService {
  private http = resolve(IHttpClient);

  async uploadSingleFile(
    file: File,
    additionalData?: Record<string, string>
  ): Promise<{ id: string; url: string; size: number }> {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('originalName', file.name);
    formData.append('mimeType', file.type);

    for (const [key, value] of Object.entries(additionalData ?? {})) {
      formData.append(key, value);
    }

    const response = await this.http.post('/api/files/upload', formData);

    if (!response.ok) {
      throw new Error(`Upload failed: HTTP ${response.status}`);
    }

    return response.json();
  }

  async uploadProfileImage(file: File, userId: string) {
    // Validate file type
    if (!file.type.startsWith('image/')) {
      throw new Error('Only image files are allowed');
    }

    // Validate file size (e.g., max 5 MiB)
    const maxSize = 5 * 1024 * 1024;
    if (file.size > maxSize) {
      throw new Error('File size must be at most 5 MiB');
    }

    return this.uploadSingleFile(file, { userId, type: 'profile' });
  }
}
```

### Multiple File Upload

Here the server expects numbered fields. `uploadDocuments` sends only files with an allowed MIME type. Tell users which files you skipped, or reject the whole selection instead.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class MultiFileUploadService {
  private http = resolve(IHttpClient);

  async uploadMultipleFiles(
    files: FileList | File[]
  ): Promise<Array<{ id: string; name: string; url: string }>> {
    const formData = new FormData();
    const fileArray = Array.from(files);

    fileArray.forEach((file, index) => {
      formData.append(`files[${index}]`, file);
      formData.append(`names[${index}]`, file.name);
    });

    // Add metadata
    formData.append('fileCount', String(fileArray.length));
    formData.append('uploadTimestamp', new Date().toISOString());

    const response = await this.http.post('/api/files/upload-multiple', formData);

    if (!response.ok) {
      throw new Error(`Multi-file upload failed: HTTP ${response.status}`);
    }

    return response.json();
  }

  async uploadDocuments(files: FileList) {
    // Filter for document types
    const allowedTypes = [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain'
    ];

    const validFiles = Array.from(files).filter(file =>
      allowedTypes.includes(file.type)
    );

    if (validFiles.length === 0) {
      throw new Error('No valid document files selected');
    }

    return this.uploadMultipleFiles(validFiles);
  }
}
```

### Upload with Progress Tracking

For byte-level upload progress, this example uses `XMLHttpRequest` **instead of** the fetch client. Its events don't run through Aurelia's client or its interceptors. A progress event at 100% doesn't mean the server accepted the file. Wait for the response.

If you also want a Cancel button, use [File Upload Cancellation](./abort-controller.md#file-upload-cancellation) instead. It returns `cancel` and a `result` promise for the response text.

```typescript
export function uploadWithProgress(
  file: File,
  onProgress: (percentage: number) => void
): Promise<unknown> {
  const formData = new FormData();
  formData.append('file', file);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.round(event.loaded / event.total * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(`Upload failed: HTTP ${xhr.status}`));
        return;
      }
      try {
        resolve(JSON.parse(xhr.responseText));
      } catch (error) {
        reject(error);
      }
    };
    xhr.onerror = () => reject(new Error('Upload failed'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    xhr.open('POST', '/api/files/upload-progress');
    xhr.send(formData);
  });
}
```

If your server supports chunked uploads, the fetch client can report **acknowledged chunks** instead. This API returns a unique string `uploadId` from `init`. It accepts numbered parts, assembles them on `finalize` and lets you delete an unfinished upload. Configure the server to expire abandoned parts too. Here `json()` serializes the start and finish requests, while each part uses `FormData`.

```typescript
import { IHttpClient, json } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class ProgressUploadService {
  private http = resolve(IHttpClient);

  async uploadFileChunked(file: File, onProgress: (percentage: number) => void) {
    const chunkSize = 1024 * 1024;
    const totalChunks = Math.ceil(file.size / chunkSize);
    const init = await this.http.post('/api/files/upload/init', json({
      filename: file.name,
      fileSize: file.size,
      totalChunks
    }));

    if (!init.ok) throw new Error(`Cannot start upload: HTTP ${init.status}`);
    const { uploadId } = await init.json();
    if (typeof uploadId !== 'string' || !uploadId) throw new Error('Missing upload ID');

    try {
      for (let index = 0; index < totalChunks; index++) {
        const start = index * chunkSize;
        const formData = new FormData();
        formData.append('uploadId', uploadId);
        formData.append('chunkIndex', String(index));
        formData.append('chunk', file.slice(start, start + chunkSize));

        const part = await this.http.post('/api/files/upload/chunk', formData);
        if (!part.ok) throw new Error(`Chunk ${index} failed: HTTP ${part.status}`);
        onProgress(Math.round((index + 1) / totalChunks * 100));
      }

      const result = await this.http.post('/api/files/upload/finalize', json({ uploadId }));
      if (!result.ok) throw new Error(`Cannot finish upload: HTTP ${result.status}`);
      return result.json();
    } catch (error) {
      // Best effort only. Preserve the original failure.
      await this.http.delete(`/api/files/upload/${encodeURIComponent(uploadId)}`).catch(() => {});
      throw error;
    }
  }
}
```

## Advanced Form Handling

### Form Validation Integration

Suppose the server accepts a valid email address with a 204 and reports a duplicate with a 422 and a JSON array such as `[{"field":"email","message":"Already registered"}]`. In a convention-based app, put these files beside `my-app.html`. In that template, add `<import from="./signup-form"></import>` and `<signup-form></signup-form>`.

Use the default client here. With `rejectErrorResponses()` or `useStandardConfiguration()`, a 422 reaches `catch` as a rejected `Response` instead of reaching the field-error check. See [Error Response Handling](response-types.md#error-response-handling).

With the default app settings, Aurelia prevents native submission for a form without an `action`. Submit a duplicate, then correct the address. The old message clears when you **submit again**, not when you type. A successful response shows “Saved”.

```html
<!-- signup-form.html -->
<form submit.trigger="submit($event.currentTarget)">
  <label>Email <input type="email" name="email" required readonly.bind="saving"></label>
  <button type="submit" disabled.bind="saving">Save</button>
  <p repeat.for="error of errors">${error.field}: ${error.message}</p>
  <p role="status">${status}</p>
</form>
```

```typescript
// signup-form.ts
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class SignupForm {
  private http = resolve(IHttpClient);
  errors: { field: string; message: string }[] = [];
  saving = false;
  status = '';

  async submit(form: HTMLFormElement) {
    if (this.saving) return;

    this.saving = true;
    this.errors = [];
    this.status = '';
    try {
      const data = new FormData(form);
      const response = await this.http.post('/api/forms/validated', data);
      if (response.status === 422) {
        this.errors = await response.json();
      } else {
        this.status = response.ok ? 'Saved' : `Save failed: HTTP ${response.status}`;
      }
    } catch {
      this.status = 'Could not confirm the save.';
    } finally {
      this.saving = false;
    }
  }
}
```

### Dynamic Form Building

Here the form definition supplies the field names and types. Use JSON-serializable values for the JSON fields.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class DynamicFormService {
  private http = resolve(IHttpClient);

  async submitDynamicForm(
    formConfig: { type: string; version: string; fields: { name: string; type: string }[] },
    values: Record<string, unknown>
  ) {
    const formData = new FormData();

    // Process form fields based on configuration
    formConfig.fields.forEach(field => {
      const value = values[field.name];

      if (value !== null && value !== undefined) {
        switch (field.type) {
          case 'file':
            if (value instanceof File) {
              formData.append(field.name, value);
            }
            break;
          case 'array':
            if (Array.isArray(value)) {
              value.forEach(item => formData.append(`${field.name}[]`, item));
            }
            break;
          case 'json':
            formData.append(field.name, JSON.stringify(value));
            break;
          default:
            formData.append(field.name, String(value));
        }
      }
    });

    // Add form metadata
    formData.append('_formType', formConfig.type);
    formData.append('_version', formConfig.version);

    const response = await this.http.post('/api/forms/dynamic', formData);

    if (!response.ok) {
      throw new Error(`Dynamic form submission failed: HTTP ${response.status}`);
    }

    return response.json();
  }
}
```

### File Upload with AbortController

Here the caller owns the controller and passes a signal. For a [component with a Cancel button](./outcome-recipes.md#id-3.-abortable-uploads-with-progress-feedback), the service in the recipe creates the controller instead and returns `cancel` and `ready`.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class AbortableUploadService {
  private http = resolve(IHttpClient);

  async upload(file: File, signal: AbortSignal) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.http.post('/api/files/upload', formData, { signal });
    if (!response.ok) throw new Error(`Upload failed: HTTP ${response.status}`);
    return response.json();
  }
}
```

Create a new `AbortController` for each upload, pass `controller.signal` and call `controller.abort()` from Cancel or when leaving the page. To cancel a group, pass the same signal to each upload and observe every result, for example with `Promise.allSettled`. Aborting doesn't undo a save on the server. See [cancellation](abort-controller.md).

## Form Data Processing

### Complex Data Structures

Bracketed names are a convention your server has to understand. Use JSON-serializable preference values and metadata.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class ComplexFormService {
  private http = resolve(IHttpClient);

  async submitComplexForm(data: {
    user: {
      name: string;
      email: string;
      avatar?: File;
    };
    preferences: Record<string, unknown>;
    documents: File[];
    metadata: unknown;
  }) {
    const formData = new FormData();

    // User data
    formData.append('user[name]', data.user.name);
    formData.append('user[email]', data.user.email);
    if (data.user.avatar) {
      formData.append('user[avatar]', data.user.avatar);
    }

    // Preferences (nested object)
    Object.entries(data.preferences).forEach(([key, value]) => {
      formData.append(`preferences[${key}]`, JSON.stringify(value));
    });

    // Multiple files
    data.documents.forEach((file, index) => {
      formData.append(`documents[${index}]`, file);
    });

    // Metadata as JSON
    formData.append('metadata', JSON.stringify(data.metadata));

    const response = await this.http.post('/api/forms/complex', formData);

    if (!response.ok) {
      throw new Error(`Complex form submission failed: HTTP ${response.status}`);
    }

    return response.json();
  }
}
```

## Best Practices

### File Type and Size Validation

Use these checks for immediate feedback. Check the file on the server too; the filename and browser-reported type do not establish its contents. Supply extensions in lowercase without a dot.

```typescript
export class FileValidationService {
  validateFile(file: File, options: {
    maxSize?: number;
    allowedTypes?: string[];
    allowedExtensions?: string[];
  }): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    // Size validation
    if (options.maxSize !== undefined && file.size > options.maxSize) {
      errors.push(`File size must be at most ${options.maxSize} bytes`);
    }

    // Type validation
    if (options.allowedTypes && !options.allowedTypes.includes(file.type)) {
      errors.push(`File type ${file.type} is not allowed`);
    }

    // Extension validation
    if (options.allowedExtensions) {
      const extension = /\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase();
      if (!extension || !options.allowedExtensions.includes(extension)) {
        errors.push('Missing or unsupported file extension');
      }
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }
}
```

### Error Handling and Recovery

Don't retry a form POST just because it threw. The server may have accepted it before the connection failed or the JSON parser rejected the reply. Keep the entered values, show the error and check the outcome before resubmitting. For automatic retries, use an API that can recognize duplicate submissions.

### Memory Management

Let local `FormData` variables go out of scope. If you preview files with `URL.createObjectURL(file)`, revoke each URL when you replace the preview or remove it from the page. Keep it alive while the user still needs it.
