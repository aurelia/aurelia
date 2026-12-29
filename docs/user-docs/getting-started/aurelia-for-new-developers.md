---
description: >-
  New to Javascript, Node.js and front-end development in general? Don't worry,
  we got you.
---

# Aurelia for new developers

Welcome to the magical world of Javascript development. This guide is for any newcomer to front-end development who isn't that experienced with modern tooling or Javascript frameworks.

## Getting started

For the purposes of this tutorial and as a general rule for any modern framework like Aurelia, you will be using a terminal of some sort. On Windows, this can be the Command Prompt or Powershell. On macOS, it'll be Terminal \(or any other Terminal alternative\), the same thing with Linux.

To work with Aurelia, you will need to install Node.js. If you are new to Node.js, it is used by almost every tool in the front-end ecosystem now, from Webpack to other niche bundlers and tools. It underpins the front-end ecosystem.

The easiest way to install Node.js is from the official website [here](https://nodejs.org/en/). Download the installer for your operating system and then follow the prompts.

## Download a code editor

To write code, you need an editor that will help you. The most popular choice for Javascript development is [Visual Studio Code](https://code.visualstudio.com/). It is a completely free and open-source code editor made by Microsoft, which has great support for Aurelia applications and Node.js.

## Create a new Aurelia project

We will be following the instructions in the [Quick install guide](quick-install-guide.md) to bootstrap a new Aurelia application. After installing Node.js, that's it. You don't need to install anything else to create a new Aurelia application, here's how we do it.

Open up a Terminal/Command Prompt window and run the following:

```bash
npx makes aurelia
```

You are going to be presented with a few options when you run this command. Don't worry, we'll go through each screen step by step.

### Step 1. Name your project

You will be asked to enter a name for your project, this can be anything you want. If you can't think of a name just enter `my-app` and then hit enter.

### Step 2. Choose your options

In step 2 you will be presented with a list of options. These are the important ones for a new app:

* "Default ESNext Aurelia 2 App" this is a basic Aurelia 2 Javascript application with Vite for the bundler.
* "Default TypeScript Aurelia 2 App" this is a basic Aurelia 2 TypeScript application with Vite for the bundler.
* "Custom Aurelia 2 Project" no defaults, you choose everything.

For this guide, choose **Default ESNext Aurelia 2 App**.

### Step 3. Install the dependencies

You are going to be asked if you want to install the Npm dependencies and the answer is yes. For this guide we are using Npm, so select option \#1.

Depending on your internet connection speed, this can take a while.

### Step 4. Run the sample app

After the installation is finished you should see a little block of text with the heading, "Get Started" follow the instructions. Run `cd my-app` (replace `my-app` with the name you chose). Then run `npm start` to run our example app.

If your browser doesn’t open, follow the URL Vite prints, usually `http://localhost:9000`.

The dev server picks up the changes you make to the files in the `src` directory of your app. Edit `my-app.html`, save it, and reload the page to see your change. Cool!

## Building your app

In the last section we created a new application and ran the development server, but in the "real world" you will build and deploy your site for production.

Stop the dev server with `Ctrl+C`. In `vite.config.js`, remove the line `useDev: true,` so that your build can use the production packages. With `@aurelia/vite-plugin` 2.0.0-rc.2, also specify production mode:

```text
npm run build -- --mode production
```

This will build your application for production and create a new folder called `dist`.

## Keep Learning

Once the CLI basics feel comfortable, continue with these focused guides:

- **Build something interactive** – Follow the [Hello World tutorial](quick-start-guide/) for a guided, hands-on walkthrough.
- **See the bigger picture** – Work through the [Complete getting started guide](complete-guide.md) to assemble a full-featured sample app.
- **Understand components** – Dive into the [component essentials](../essentials/components.md) to learn how Aurelia pairs view-models with HTML.
- **Master templates & binding** – Explore the [templates overview](../essentials/templates.md) plus the [template syntax deep dive](../templates/template-syntax/overview.md).
- **Share data across components** – Learn how and when to use the DI container in the [dependency injection overview](../getting-to-know-aurelia/dependency-injection.md).
- **Troubleshoot faster** – Bookmark [debugging and troubleshooting](../developer-guides/debugging-and-troubleshooting.md) for common fixes and CLI tips.
