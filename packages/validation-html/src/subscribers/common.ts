import { type ValidationEvent, ValidationResultTarget } from '../validation-controller';

export function updateErrors(errors: ValidationResultTarget[], host: HTMLElement, event: ValidationEvent): void {
  for (const { result } of event.removedResults) {
    if (errors.length === 0) break;
    const index = errors.findIndex(x => x.result === result);
    if (index !== -1) {
      errors.splice(index, 1);
    }
  }

  for (const { result, targets } of event.addedResults) {
    if (result.valid) continue;
    const local = targets.filter(target => host.contains(target));
    if (local.length > 0) {
      errors.push(new ValidationResultTarget(result, local));
    }
  }

  if (errors.length > 1) {
    errors.sort(compareTargets);
  }
}

function compareTargets(a: ValidationResultTarget, b: ValidationResultTarget): number {
  const left = a.targets[0];
  const right = b.targets[0];
  if (left === right) return 0;
  return (left.compareDocumentPosition(right) & 2 /* DOCUMENT_POSITION_PRECEDING */) === 0 ? -1 : 1;
}
