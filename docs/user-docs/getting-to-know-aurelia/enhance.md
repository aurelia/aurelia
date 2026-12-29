---
description: >-
  Learn how to use Aurelia's enhance feature to add interactivity to existing HTML,
  integrate with other frameworks, hydrate server-rendered content, and create
  multiple Aurelia instances in your application.
---

# Enhance

## What is Enhancement?

Enhancement adds Aurelia's data binding, templating, and component features directly to HTML already in the page. The existing DOM stays in place while Aurelia connects it to your data and behavior.

This is perfect for:
- **Progressive enhancement** of server-rendered pages
- **Integration** with existing applications or other frameworks  
- **Widget development** where you control specific sections of a page
- **Content Management Systems** where you want to add interactivity to generated content
- **Legacy application modernization** done incrementally

Standard startup renders an Aurelia application into a host. Enhancement applies Aurelia behavior to markup already present in that host.

> **Before you start:** Review [App configuration and startup](app-configuration-and-startup.md) to understand the standard bootstrap flow; enhancement builds on those concepts.

## Understanding What Gets Enhanced

When you enhance an element, Aurelia treats that element as if it were the template of a custom element. The existing HTML becomes the "template" and your component object becomes the "view model" that provides data and behavior.

### Basic Enhancement Syntax

```typescript
// Using the convenience method (recommended)
const enhanceRoot = await Aurelia.enhance({
  host: document.querySelector('#my-content'),
  component: { message: 'Hello World' }
});

// Using instance method  
const au = new Aurelia();
const enhanceRoot = await au.enhance({
  host: document.querySelector('#my-content'),
  component: { message: 'Hello World' }
});
```

### Component Types: Classes, Instances, or Objects

You can enhance with three different component types:

```typescript
// 1. Plain object (most common for simple cases)
const enhanceRoot = await Aurelia.enhance({
  host: element,
  component: {
    message: 'Hello',
    items: [1, 2, 3],
    handleClick() { 
      console.log('Clicked!'); 
    }
  }
});

// 2. Class instance (when you need constructor logic)
class MyViewModel {
  message = 'Hello';
  constructor() {
    // initialization logic
  }
}
const enhanceRoot = await Aurelia.enhance({
  host: element,
  component: new MyViewModel()
});

// 3. Custom element class (for reusable components)
@customElement({ name: 'my-widget' })
class MyWidget {
  @bindable message: string;
}
const enhanceRoot = await Aurelia.enhance({
  host: element,
  component: MyWidget
});
```

### Key Enhancement Concepts

1. **Existing DOM is preserved**: Enhancement connects Aurelia behavior to your current HTML.
2. **Existing event handlers remain**: Any JavaScript event listeners you've already attached stay functional, except on elements that Aurelia renders from a copy. These are elements with a template controller such as `if.bind` or `repeat.for`, the content of a custom element with `<au-slot>`, and everything inside them  
3. **Manual lifecycle management**: Deactivate and dispose the enhancement root during permanent cleanup.
4. **Forms without an `action`**: By default, Aurelia prevents a form inside the enhanced element from submitting if its `action` is missing or empty. Give each form that the server handles a nonempty `action`
5. **Template compilation**: Aurelia compiles the existing HTML for bindings and directives. This includes text from users that the server wrote into the page. Even when it is escaped for HTML, `${...}` in it runs as an expression. Keep such text out of the enhanced element, or load it as data and bind it
6. **Bindings on the element itself**: Aurelia connects what's inside the enhanced element. A binding on the element itself, as in `<button id="save" click.trigger="save()">`, stops with [AUR0757](../developer-guides/error-messages/runtime-html/aur0757.md). Put an element around it and enhance that one
7. **Plugins with app tasks**: With `Aurelia.register(plugin).enhance(...)`, the app tasks of a plugin don't run. The state plugin, for example, fails without them. Register such a plugin in the container that you [pass to `enhance`](#using-custom-containers)

### Proper Cleanup

During permanent cleanup, deactivate the enhanced content and dispose its root:

```typescript
const enhanceRoot = await Aurelia.enhance({ host, component });

// Later, during permanent cleanup:
await enhanceRoot.deactivate();
enhanceRoot.dispose();
```

## Practical Enhancement Examples

### Server-Rendered Content Enhancement

Suppose your server renders this HTML:

```html
<!-- Server-rendered content -->
<div id="user-profile">
  <h2>Welcome back!</h2>
  <div class="stats">
    <span>Loading user data...</span>
  </div>
  <button id="refresh-btn">Refresh</button>
</div>
```

You can enhance it to make it interactive:

```typescript
import Aurelia from 'aurelia';

// Your existing server-rendered element
const profileElement = document.querySelector<HTMLElement>('#user-profile');

// Enhance with Aurelia interactivity
const enhanceRoot = await Aurelia.enhance({
  host: profileElement,
  component: {
    username: 'Loading...',
    loginCount: 0,
    
    async created() {
      // Load user data when component initializes
      const userData = await fetch('/api/user/profile').then(r => r.json());
      this.username = userData.username;
      this.loginCount = userData.loginCount;
    },
    
    refreshData() {
      this.created(); // Reload data
    }
  }
});

// Update your HTML to use bindings:
// <h2>Welcome back, ${username}!</h2>
// <div class="stats">
//   <span>Login count: ${loginCount}</span>
// </div>
// <button click.trigger="refreshData()">Refresh</button>
```

### Widget Integration Example

Create interactive widgets within existing pages:

```html
<!-- Existing page content -->
<div class="article">
  <h1>My Blog Post</h1>
  <p>Some content...</p>
  
  <!-- Widget placeholder -->
  <div id="comment-widget">
    <h3>Comments</h3>
    <div class="loading">Loading comments...</div>
  </div>
</div>
```

```typescript
// Enhance just the comment widget
const commentWidget = document.querySelector<HTMLElement>('#comment-widget');

const enhanceRoot = await Aurelia.enhance({
  host: commentWidget,
  component: {
    comments: [],
    newComment: '',
    
    async created() {
      this.comments = await this.loadComments();
    },
    
    async loadComments() {
      return fetch('/api/comments/123').then(r => r.json());
    },
    
    async addComment() {
      if (!this.newComment.trim()) return;
      
      await fetch('/api/comments', {
        method: 'POST',
        body: JSON.stringify({ text: this.newComment }),
        headers: { 'Content-Type': 'application/json' }
      });
      
      this.newComment = '';
      this.comments = await this.loadComments();
    }
  }
});

// Update HTML to:
// <div id="comment-widget">
//   <h3>Comments (${comments.length})</h3>
//   <div repeat.for="comment of comments">
//     <p>${comment.text}</p>
//   </div>
//   <div>
//     <input value.bind="newComment" placeholder="Add comment...">
//     <button click.trigger="addComment()">Post</button>
//   </div>
// </div>
```

## Dynamic Content Enhancement

Enhancement is perfect for content that gets added to the page after initial load.

### Enhancing Dynamically Loaded Content

```typescript
import { IAurelia, resolve } from 'aurelia';

export class DynamicContentComponent {
  private enhancedRoots: Array<any> = [];
  private currentUser = 'Ann';
  
  constructor(private au = resolve(IAurelia)) {}

  private likePost(postId: number) {
    console.log('Like', postId);
  }

  private sharePost(postId: number) {
    console.log('Share', postId);
  }

  async loadMoreContent() {
    // Load HTML from server
    const response = await fetch('/api/content/next-page');
    const htmlContent = await response.text();
    
    // Create container for new content
    const container = document.createElement('div');
    container.innerHTML = htmlContent;
    document.querySelector('#content-area').appendChild(container);
    
    // Enhance the new content
    const enhanceRoot = await this.au.enhance({
      host: container,
      component: {
        currentUser: this.currentUser,
        likePost: (postId) => this.likePost(postId),
        sharePost: (postId) => this.sharePost(postId)
      }
    });
    
    // Keep track for cleanup
    this.enhancedRoots.push(enhanceRoot);
  }
  
  // Clean up when component is destroyed
  async detaching() {
    for (const root of this.enhancedRoots) {
      await root.deactivate();
      root.dispose();
      root.host.remove();
    }
    this.enhancedRoots = [];
  }
}
```

### Enhancing Modal or Dialog Content

```typescript
import Aurelia from 'aurelia';

export class ModalService {
  private currentModal: any = null;
  
  async showModal(contentHtml: string, viewModel: any) {
    // Create modal element
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.innerHTML = `
      <div class="modal-content">
        <button class="close" click.trigger="closeModal()">&times;</button>
        ${contentHtml}
      </div>
    `;
    
    document.body.appendChild(modal);

    // Enhance the modal content
    this.currentModal = await Aurelia.enhance({
      host: modal,
      component: Object.assign(viewModel, {
        closeModal: () => this.closeModal()
      })
    });
  }
  
  async closeModal() {
    if (this.currentModal) {
      await this.currentModal.deactivate();
      this.currentModal.dispose();
      this.currentModal.host.remove();
      this.currentModal = null;
    }
  }
}
```

## Advanced Enhancement Patterns

### Using Custom Containers

When you need specific services or configurations for enhanced content:

```typescript
import { DI, Registration } from '@aurelia/kernel';
import { StandardConfiguration } from '@aurelia/runtime-html';
import Aurelia, { LoggerConfiguration, LogLevel } from 'aurelia';

// Create custom container for widget
const widgetContainer = DI.createContainer()
  .register(
    StandardConfiguration,
    Registration.singleton('ApiService', MyApiService),
    LoggerConfiguration.create({ level: LogLevel.debug })
  );

const enhanceRoot = await Aurelia.enhance({
  host: document.querySelector('#my-widget'),
  component: MyWidget,
  container: widgetContainer  // Use custom container
});
```

### Lifecycle Hooks in Enhanced Components

Enhanced components support all standard Aurelia lifecycle hooks:

```typescript
const enhanceRoot = await Aurelia.enhance({
  host: element,
  component: {
    data: null,
    
    // Called when component is being set up
    created() {
      console.log('Component created');
    },
    
    // Called before data binding starts
    binding() {
      console.log('Starting data binding');
    },
    
    // Called after data binding completes
    bound() {
      console.log('Data binding complete');
    },
    
    // Called when component is being attached to DOM
    attaching() {
      console.log('Attaching to DOM');
    },
    
    // Called after component is attached to DOM
    attached() {
      console.log('Attached to DOM - ready for user interaction');
      // Good place for focus, animations, etc.
    },
    
    // Called when component is being removed
    detaching() {
      console.log('Detaching from DOM');
    },
    
    // Called when data bindings are being torn down
    unbinding() {
      console.log('Unbinding data');
      // Cleanup subscriptions, timers, etc.
    }
  }
});
```

## Common Enhancement Patterns

### Progressive Enhancement Checklist

1. **Identify enhancement targets**: Elements that need interactivity
2. **Preserve existing functionality**: Keep existing event handlers working
3. **Plan your data flow**: How will data get to enhanced components?
4. **Handle permanent cleanup**: Deactivate and dispose each enhancement root
5. **Test without JavaScript**: Ensure basic functionality works without enhancement

### Best Practices

- **Start small**: Enhance specific widgets before entire sections
- **Use meaningful component objects**: Include methods and properties that make sense
- **Handle errors gracefully**: Enhancement might fail if DOM structure changes
- **Document what gets enhanced**: Make it clear to other developers
- **Consider performance**: Don't enhance too many elements at once

### When NOT to Use Enhancement

- **New applications**: Use regular `Aurelia.app()` for greenfield projects
- **Full page control**: When you control the entire page, standard app startup is simpler
- **Simple static content**: If content doesn't need interactivity
- **Performance critical sections**: Enhancement has overhead compared to pre-compiled templates

Enhancement shines when you need to add Aurelia's power to existing content without rebuilding everything from scratch.

## Next steps

- Use [dynamic composition](dynamic-composition.md) when you need to render different components inside an enhanced region.
- Combine enhancement with [watching data](watching-data.md) to react to model changes in legacy markup.
- Explore [portalling elements](portalling-elements.md) for UI that needs to escape its original DOM location.
