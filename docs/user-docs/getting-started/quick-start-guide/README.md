---
description: >-
  Learn the basics of Aurelia by building an interactive Hello, World!
  application from scratch
---

# Hello World Tutorial

Build your first Aurelia app in 10 minutes! This complete guide takes you from zero to a working interactive application with live data binding.

## What You'll Build

An interactive hello world app where typing in a text field instantly updates the greeting. No page refreshes, no complex setup - just pure Aurelia magic.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/getting-started/hello-world?file=src/hello-name.html" %}

## Prerequisites

- [Node.js](https://nodejs.org/en/) 24.x and npm for this tutorial
- Basic knowledge of JavaScript, HTML, and CSS

## Step 1: Create Your Project

If you already started a Default app in the Quick Install Guide, keep it running and go to Step 2. Use your project folder wherever the tutorial says `hello-world`. Otherwise, open a terminal and create a new project:

```bash
npx makes aurelia
```

When prompted:
- Project name: `hello-world`
- Setup: Choose **Default TypeScript Aurelia 2 App** or **Default ESNext Aurelia 2 App** (JavaScript)
- Install dependencies: **Yes, use npm**

Navigate to your project and start the development server:

```bash
cd hello-world
npm start
```

A browser window opens with a short text such as "Delete me". Congratulations! You just ran your first Aurelia app.

## Step 2: Understand the Basics

If you chose JavaScript, use `.js` wherever the tutorial says `.ts`. Edit the existing `src/my-app.js` and create `src/hello-name.js` in Step 3. Don't add a second file called `my-app.ts`.

Aurelia apps are built with **components** that have two parts:
- **View-model** (`.ts`/`.js`): Your logic and data
- **View** (`.html`): Your template

Open `src/my-app.ts` and replace its contents with your first view-model:

```typescript
export class MyApp {
  message = 'Hello World!';
}
```

And replace the contents of `src/my-app.html` with the view:

```html
<div class="message">${message}</div>
```

Save both files and reload the page. You should see **Hello World!**

The `${message}` syntax is **string interpolation** - it displays the value from your view-model.

## Step 3: Create an Interactive Component

Let's build something more interesting. Create a new component for personalized greetings.

Create `src/hello-name.ts`:

```typescript
export class HelloName {
  name = 'World';
}
```

Create `src/hello-name.html`:

```html
<div>
  <h2>Hello, ${name}!</h2>
  <p>
    <label>Enter your name:</label>
    <input type="text" value.bind="name">
  </p>
</div>
```

The magic is in `value.bind="name"` - this creates **two-way binding** between the input and your view-model property. Change one, and the other updates automatically.

## Step 4: Use Your Component

Update `src/my-app.html` to use your new component:

```html
<import from="./hello-name"></import>

<div class="app">
  <h1>My Aurelia App</h1>
  <hello-name></hello-name>
</div>
```

**Important:** The `<import>` element is required to use your component. It tells Aurelia to load the `hello-name` component from the specified path. Without it, `<hello-name>` stays empty unless you registered the component elsewhere.

**Alternative:** You can also [register components globally](../../essentials/components.md#option-2-global-registration) in `main.ts` if you want to use them everywhere without imports.

## Step 5: Test Your App

Save your files and reload the page in the browser. You'll see:
- A heading that says "Hello, World!"
- A text input with "World" pre-filled
- As you type in the input, the heading updates instantly

That's it! You've built a reactive Aurelia application with:
- Custom components
- Data binding
- Real-time updates

Using VS Code? [Change one word in `value.bind`](inspect-a-binding.md), predict what the heading will do, and check your answer in the editor and the browser.

## Key Concepts You Learned

1. **Components**: Building blocks made of view-models and views
2. **String Interpolation**: `${property}` displays data in templates
3. **Two-way Binding**: `value.bind` keeps input and data synchronized
4. **Component Registration**: `<import>` and custom element tags
5. **Conventions**: File names become component names

## Next Steps

Ready to dive deeper? Explore:

- [Template Syntax](../../templates/template-syntax/overview.md) - loops, conditionals, and more bindings
- [Component Lifecycle](../../components/components.md) - hooks for advanced behavior  
- [Dependency Injection](../../essentials/dependency-injection.md) - sharing services between components
- [Router](../../router/getting-started.md) - multi-page applications

The fundamentals you learned here apply to every Aurelia app you'll build. Start experimenting and see what you can create!

