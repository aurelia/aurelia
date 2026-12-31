import * as Overview from './overview.html';

export class App {
  static routes = [
    { path: '', component: Overview },
    { path: 'details', component: import('./details.html') },
  ];
}
