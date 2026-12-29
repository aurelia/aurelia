---
description: Add a detail route with parameters and protect it with router guards.
---

# Step 4: Detail route + guards

In this step you will add a parameterized detail route, link the project cards to it, and guard it with `canLoad` and `canUnload`.

## 1. Add the detail route

Update `src/pages/projects-page.ts` to add the detail child route:

```typescript
import { route } from '@aurelia/router';
import { ProjectDetailPage } from './project-detail-page';
import { ProjectsActivityPage } from './projects-activity-page';
import { ProjectsOverviewPage } from './projects-overview-page';

@route({
  routes: [
    { path: ['', 'overview'], component: ProjectsOverviewPage, title: 'Overview' },
    { path: 'activity', component: ProjectsActivityPage, title: 'Activity' },
    { id: 'project-detail', path: 'detail/:id', component: ProjectDetailPage, title: 'Project Detail' }
  ]
})
export class ProjectsPage {}
```

The route id is `project-detail`. The project card links to the path `detail/:id`.

Update `src/components/project-card.html` to add the link before the Remove button:

```html
<import from="./task-list"></import>

<section class="project-card">
  <header class="project-card__header">
    <h3>${project.name}</h3>
    <span class="project-card__count">
      ${project.tasks.length} tasks
    </span>
  </header>

  <task-list tasks.bind="project.tasks" project-id.bind="project.id"></task-list>

  <footer class="project-card__footer">
    <a load="../detail/${project.id}">
      Open project
    </a>
    <button class="project-card__remove" click.trigger="remove()">
      Remove
    </button>
  </footer>
</section>
```

A custom element that no route loads doesn't own a route context. Its links and the `IContextRouter` it injects belong to the nearest routed component, or to the root component when there is none. Here the Overview page owns the card's link. `../` goes up to the Projects layout, where `detail/:id` is defined. For the Onboarding project, `project.id` is `alpha`, so the link opens `/projects/detail/alpha`.

On RC.2, `load="route: project-detail; params.bind: { id: project.id }"` doesn't find the route in the layout from here. See [Moving a link from a layout into a page](../../router/route-expression-syntax.md#moving-a-link-from-a-layout-into-a-page).

## 2. Build the detail page

Create `src/pages/project-detail-page.ts`:

```typescript
import { IRouteViewModel, Params } from '@aurelia/router';
import { Project } from '../models';
import { PROJECTS } from '../project-data';

export class ProjectDetailPage implements IRouteViewModel {
  projectId = '';
  project: Project | null = null;
  noteDraft = '';

  canLoad(params: Params): boolean | string {
    const candidate = PROJECTS.find(item => item.id === params.id);
    return candidate ? true : 'projects';
  }

  loading(params: Params): void {
    this.projectId = params.id ?? '';
    this.project = PROJECTS.find(item => item.id === this.projectId) ?? null;
  }

  canUnload(): boolean {
    if (!this.noteDraft.trim()) return true;
    return confirm('You have an unsaved note. Leave this page?');
  }

  saveNote(): void {
    this.noteDraft = '';
  }
}
```

Create `src/pages/project-detail-page.html`:

```html
<import from="../components/app-shell"></import>

<app-shell>
  <h1 au-slot="title">${project?.name ?? 'Project'}</h1>
  <a au-slot="actions" load="../overview">Back to Projects</a>

  <section if.bind="project">
    <p class="project-meta">Project id: ${projectId}</p>

    <label class="note">
      <span>Note</span>
      <textarea value.bind="noteDraft" placeholder="Add a quick note"></textarea>
    </label>
    <button if.bind="noteDraft" click.trigger="saveNote()">Save Note</button>

    <ul class="task-list">
      <li repeat.for="task of project.tasks">
        <span class.bind="task.done ? 'task-item__done' : ''">${task.title}</span>
      </li>
    </ul>
  </section>

  <p if.bind="!project">Project not found.</p>
</app-shell>
```

**Guard recap:**
- `canLoad` prevents invalid IDs and redirects to `projects`. A string returned from a guard is a path from the root of the application, so `'projects'` means `/projects` whichever page returns it. A project that you add on the Overview page is not in `PROJECTS`, so its Open project link leads back to `/projects` too.
- `canUnload` prompts when there is unsaved user input.

Next step: [Step 5: Router events + polish](step-5-router-events-and-polish.md)
