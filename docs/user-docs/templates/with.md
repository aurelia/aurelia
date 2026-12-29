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

Suppose you put `<section with.bind="user">` inside a cached `if`. Hide the section, select a different user, then show it again. The heading shows the new user’s name. Aurelia reuses the same view and child components.

Whether `with` creates the view or adopts it during hydration, Aurelia disposes of the view when it disposes of the `with` controller.

## Gotchas

- `with` expects an **object**. If your value can be `null`/`undefined`, guard it:

  ```html
  <template with.bind="user || {}">
    ${firstName}
  </template>
  ```

- Some parts inside `with` keep the object that was there first: the content of an `if`, `else`, `switch`, or `promise`, the content for an `<au-slot>`, and in the rows of a `repeat`, everything except the items. If `user` is loaded later, these parts stay empty. If another user is selected later, an input in them still changes the first one. Write the whole path there, such as `user.firstName`, or pass the object to a component:

  ```html
  <user-form user.bind="user"></user-form>
  ```

- Prefer `<let>` when you only need a couple of local aliases and don’t need to re-scope a whole block.

