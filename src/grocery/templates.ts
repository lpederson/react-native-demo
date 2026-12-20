import type { ListKind } from './core/listKinds';
import type { GroceryList, ItemDetails } from './core/types';

/** A ready-made list to start from. */
export interface ListTemplate {
  id: string;
  name: string;
  icon: string;
  kind: ListKind;
  items: ItemDetails[];
  /** Names that become the new list's staples. */
  staples?: ItemDetails[];
}

const names = (text: string): ItemDetails[] =>
  text.split(',').map(name => ({ name: name.trim() }));

export const TEMPLATES: ListTemplate[] = [
  {
    id: 'weekly',
    name: 'Weekly shop',
    icon: '🛒',
    kind: 'grocery',
    items: names('milk, eggs, bread, butter, bananas, apples, cheese, coffee'),
    staples: names('milk, eggs, bread, bananas'),
  },
  {
    id: 'party',
    name: 'Party',
    icon: '🎉',
    kind: 'grocery',
    items: names(
      'chips, dip, soda, ice, napkins, paper plates, cups, cake, candles',
    ),
  },
  {
    id: 'bbq',
    name: 'Barbecue',
    icon: '🍔',
    kind: 'grocery',
    items: names(
      'burgers, buns, hot dogs, ketchup, mustard, charcoal, corn, salad',
    ),
  },
  {
    id: 'baking',
    name: 'Baking',
    icon: '🧁',
    kind: 'grocery',
    items: names(
      'flour, sugar, brown sugar, butter, eggs, baking soda, vanilla, chocolate chips',
    ),
  },
  {
    id: 'camping',
    name: 'Camping',
    icon: '🏕️',
    kind: 'other',
    items: names(
      'tent, sleeping bags, flashlight, batteries, matches, bug spray, sunscreen, water',
    ),
  },
  {
    id: 'beach',
    name: 'Beach day',
    icon: '🏖️',
    kind: 'other',
    items: names('sunscreen, towels, umbrella, water, snacks, hats'),
  },
  {
    id: 'first-aid',
    name: 'First aid kit',
    icon: '🩹',
    kind: 'pharmacy',
    items: names(
      'plasters, gauze, antiseptic, pain relief, tweezers, allergy tablets',
    ),
  },
  {
    id: 'new-home',
    name: 'New home',
    icon: '🏠',
    kind: 'hardware',
    items: names(
      'lightbulbs, batteries, smoke alarm, extension cord, toolkit, picture hooks, trash bags',
    ),
  },
];

/** A template made from one of the user's lists: what it is waiting for. */
export function templateFromList(list: GroceryList): ListTemplate {
  return {
    id: `list:${list.id}`,
    name: `${list.name} (copy)`,
    icon: '📋',
    kind: (list.kind ?? 'grocery') as ListKind,
    items: list.items
      .filter(item => !item.checkedOff)
      .map(({ name, quantity, note }) => ({
        name,
        ...(quantity && { quantity }),
        ...(note && { note }),
      })),
    staples: list.staples,
  };
}
