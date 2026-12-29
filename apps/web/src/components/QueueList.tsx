import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { ListOrdered } from 'lucide-react';
import type { WatchItem } from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { SortableQueueItem } from './SortableQueueItem';

interface QueueListProps {
  items: WatchItem[];
  isBusy: boolean;
  onMove: (itemId: string, toPosition: number) => void;
  onComplete: (item: WatchItem) => void;
  onEdit: (item: WatchItem) => void;
  onDelete: (item: WatchItem) => void;
}

export function QueueList({
  items,
  isBusy,
  onMove,
  onComplete,
  onEdit,
  onDelete,
}: QueueListProps) {
  const { t } = useI18n();
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const toPosition = items.findIndex((item) => item.id === over.id);
    if (toPosition !== -1) {
      onMove(String(active.id), toPosition);
    }
  };

  if (items.length === 0) {
    return null;
  }

  return (
    <section aria-label="Ordered Watch Queue" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5">
        <div className="flex items-center gap-2">
          <ListOrdered className="w-4 h-4 text-amber-400 shrink-0" />
          <h2 className="text-base font-semibold text-zinc-100">
            {t('queue.title', { count: items.length })}
          </h2>
        </div>
        <span className="text-[11px] sm:text-xs text-zinc-500">
          {t('queue.reorderHint')}
        </span>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={items.map((i) => i.id)}
          strategy={verticalListSortingStrategy}
        >
          <ul className="space-y-2.5">
            {items.map((item, idx) => (
              <SortableQueueItem
                key={item.id}
                item={item}
                index={idx}
                totalCount={items.length}
                isBusy={isBusy}
                onMove={onMove}
                onComplete={onComplete}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </section>
  );
}
