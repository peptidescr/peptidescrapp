/**
 * Chrome's built-in translator (and Google Translate and some extensions) swaps the page's text for its own <font>
 * elements, behind React's back. When React later removes some of that text, or inserts something next to it, the
 * browser throws ("The node to be removed is not a child of this node") and the whole app goes blank. That was
 * reported on Peptides CR translated to English in December 2026: Rewards, another tab, Rewards again, then an empty
 * page.
 *
 * This makes those two calls cope with a node the translator has already moved, the usual workaround
 * (facebook/react#11538): a removal of text that's no longer there is skipped, and an insertion next to text that's
 * no longer there goes at the end of the same parent rather than nowhere. A translated page can then show some text
 * as first translated instead of updated, which is far better than a blank one. Untranslated pages never take either
 * path: React's nodes are always where React put them.
 */
export function guardAgainstTranslators(proto: Node | undefined = typeof Node === 'function' ? Node.prototype : undefined): void {
  if (!proto) return
  const guarded = proto as Node & { __translationGuard?: true }
  if (guarded.__translationGuard) return
  guarded.__translationGuard = true

  const removeChild = proto.removeChild
  proto.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) return child
    return removeChild.call(this, child) as T
  }

  const insertBefore = proto.insertBefore
  proto.insertBefore = function <T extends Node>(this: Node, node: T, reference: Node | null): T {
    if (reference && reference.parentNode !== this) return insertBefore.call(this, node, null) as T
    return insertBefore.call(this, node, reference) as T
  }
}
