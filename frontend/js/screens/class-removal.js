/**
 * Removing a class that has been read, with Undo. The row leaves the list at once and the
 * server is told in the background. Undo waits for that to finish before it asks for the class
 * back, so the two can't arrive out of order.
 */
import { messageFor, removeSyllabus, restoreSyllabus } from '../api.js';
import { toast } from '../toast.js';

/**
 * @param list  the upload screen's rows: {takeOut(row) -> where it was, or -1, putBack(row, index, {focus})}
 * @param io    stand-ins for tests: {remove, restore, notify}
 */
export function classRemoval(list, { remove = removeSyllabus, restore = restoreSyllabus, notify = toast } = {}) {
  const removed = new Set(); // ids: a class list asked for before the removal must not bring one back

  return {
    isRemoved: (id) => removed.has(id),
    remove(row) {
      const index = list.takeOut(row);
      if (index === -1) return;
      const { id, class_name: name } = row.syllabus;
      removed.add(id);
      const deleting = remove(id).then(() => true, (error) => {
        if (error?.status === 404) return true; // the server no longer has it
        removed.delete(id);
        list.putBack(row, index, { focus: false });
        notify(`I couldn't remove ${name}. ${messageFor(error)}`);
        return false;
      });
      notify(`Removed ${name}.`, async () => {
        if (!(await deleting)) return; // it never left, and it's back in the list already
        row.syllabus = await restore(id);
        removed.delete(id);
        list.putBack(row, index, { focus: true });
      });
    },
  };
}
