---
description: Change the binding context for a section of a template using Aurelia's built-in with template controller.
---

# `with.bind`

`with` is a **template controller** that creates a new binding scope for its content. It’s useful when you want to “zoom in” on an object so you don’t have to repeat a prefix like `user.` everywhere.

## Basic usage

```html
<template with.bind="user">
  <h2>${firstName} ${lastName}</h2>
  <p>${email}</p>
</template>
```

The inner template’s binding context becomes `user`, so `firstName` resolves as `user.firstName`, etc.

You can also put `with.bind` on a real element:

```html
<section with.bind="user">
  <h2>${firstName} ${lastName}</h2>
</section>
```

## “Shape” a small context object

Sometimes you don’t want to pass the whole object through — just a few values (or renamed values):

```html
<template with.bind="{ profile: user.profile, canEdit: permissions.admin }">
  <user-profile profile.bind="profile"></user-profile>
  <button disabled.bind="!canEdit">Edit</button>
</template>
```

## Updates and lifecycle

When you replace `user` with a different object, `with` updates the bindings in the existing view. Here, `if` controls whether the email field is visible:

```html
<section with.bind="user">
  <h2>${firstName} ${lastName}</h2>
  <input if.bind="canEdit" aria-label="Email" value.bind="email">
</section>
```

If `canEdit` stays true when you switch users, the same input displays the new user’s email. Your next edit updates that user’s `email` property.

A [cached `if`](conditional-rendering.md#caching-behavior) around the whole section keeps the `with` view and its child components. If you switch users while the section is hidden, the editor shows the new user when it reopens.

## Gotchas

- `with` expects an **object**. If your value can be `null`/`undefined`, guard it:

  ```html
  <template with.bind="user || {}">
    ${firstName}
  </template>
  ```

- Prefer `<let>` when you only need a couple of local aliases and don’t need to re-scope a whole block.

