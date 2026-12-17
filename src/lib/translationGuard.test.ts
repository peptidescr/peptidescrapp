import { describe, expect, it } from 'vitest'
import { guardAgainstTranslators } from './translationGuard'

/** Just enough of a DOM node: children in order, and the browser's refusals for a node that isn't a child. */
class FakeNode {
  parentNode: FakeNode | null = null
  children: FakeNode[] = []
  readonly name: string
  constructor(name: string) {
    this.name = name
  }
  removeChild(child: FakeNode): FakeNode {
    if (child.parentNode !== this) throw new Error('NotFoundError: The node to be removed is not a child of this node.')
    this.children.splice(this.children.indexOf(child), 1)
    child.parentNode = null
    return child
  }
  insertBefore(node: FakeNode, reference: FakeNode | null): FakeNode {
    if (reference && reference.parentNode !== this) throw new Error('NotFoundError: The node before which the new node is to be inserted is not a child of this node.')
    if (node.parentNode) node.parentNode.removeChild(node)
    const at = reference ? this.children.indexOf(reference) : this.children.length
    this.children.splice(at, 0, node)
    node.parentNode = this
    return node
  }
  /** What a translator does to a piece of text: swaps it for its own element. */
  translate(text: FakeNode): FakeNode {
    const font = new FakeNode('font')
    this.children[this.children.indexOf(text)] = font
    font.parentNode = this
    text.parentNode = null
    return font
  }
}

function page() {
  const p = new FakeNode('p')
  const hola = new FakeNode('hola')
  const b = new FakeNode('b')
  p.insertBefore(hola, null)
  p.insertBefore(b, null)
  return { p, hola, b }
}

describe('guarding the page against translators', () => {
  it('without the guard, removing translated text throws: the blank page', () => {
    const { p, hola } = page()
    p.translate(hola)
    expect(() => p.removeChild(hola)).toThrow('NotFoundError')
  })

  it('skips removing text a translator already took away, and removes everything else as before', () => {
    class Guarded extends FakeNode {}
    guardAgainstTranslators(Guarded.prototype as unknown as Node)
    const p = new Guarded('p')
    const hola = new FakeNode('hola')
    const b = new FakeNode('b')
    p.insertBefore(hola, null)
    p.insertBefore(b, null)
    p.translate(hola)
    expect(p.removeChild(hola)).toBe(hola)
    expect(p.children.map((c) => c.name)).toEqual(['font', 'b'])
    p.removeChild(b)
    expect(p.children.map((c) => c.name)).toEqual(['font'])
  })

  it('puts something meant to go before translated text at the end instead of throwing, and inserts normally otherwise', () => {
    class Guarded extends FakeNode {}
    guardAgainstTranslators(Guarded.prototype as unknown as Node)
    const p = new Guarded('p')
    const texto = new FakeNode('texto')
    const b = new FakeNode('b')
    p.insertBefore(texto, null)
    p.insertBefore(b, null)
    p.translate(texto)
    p.insertBefore(new FakeNode('nuevo'), texto)
    expect(p.children.map((c) => c.name)).toEqual(['font', 'b', 'nuevo'])
    p.insertBefore(new FakeNode('i'), b)
    expect(p.children.map((c) => c.name)).toEqual(['font', 'i', 'b', 'nuevo'])
  })

  it('applies once, however many times it is called', () => {
    class Guarded extends FakeNode {}
    const proto = Guarded.prototype as unknown as Node
    guardAgainstTranslators(proto)
    const once = proto.removeChild
    guardAgainstTranslators(proto)
    expect(proto.removeChild).toBe(once)
  })
})
