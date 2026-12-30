import type { ReactNode } from 'react';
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
import { ListOrdered, Maximize2 } from 'lucide-react';
import type { FirstScheduledSlotInfo, WatchItem } from '@watchbook/shared';
import { useI18n } from '../context/I18nContext';
import { SortableQueueItem } from './SortableQueueItem';

export interface QueueListProps {
  items: WatchItem[];
  isBusy: boolean;
  variant?: 'full' | 'sidebar';
  hideHeader?: boolean;
  hasActiveRoutine?: boolean;
  scheduleByItemId?: Record<string, FirstScheduledSlotInfo>;
  hoveredItemId?: string | null;
  onHoverItem?: (itemId: string | null) => void;
  onMove: (itemId: string, toPosition: number) => void;
  onComplete: (item: WatchItem) => void;
  onOpenDetail?: (item: WatchItem) => void;
  onQuickStepEpisode?: (item: WatchItem) => void;
  onEdit: (item: WatchItem) => void;
  onDelete: (item: WatchItem) => void;
  onExpandToFullQueue?: () => void;
  headerExtra?: ReactNode;
}

export function QueueList({
  items,
  isBusy,
  variant = 'full',
  hideHeader = false,
  hasActiveRoutine = false,
  scheduleByItemId,
  hoveredItemId = null,
  onHoverItem,
  onMove,
  onComplete,
  onOpenDetail,
  onQuickStepEpisode,
  onEdit,
  onDelete,
  onExpandToFullQueue,
  headerExtra,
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

  if (variant === 'sidebar') {
    return (
      <div className="flex flex-col h-full min-h-0">
        <div className="shrink-0 px-3.5 py-3 border-b border-br-line-subtle flex items-start justify-between gap-2 bg-br-raised/50">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5">
              <ListOrdered className="w-4 h-4 text-br-cyan-text shrink-0" />
              <h2 className="text-xs font-semibold text-br-ink truncate">
                {t('view.queueCount', { count: items.length })}
              </h2>
            </div>
            <p className="text-[11px] text-br-ink-3 leading-tight">
              {t('queue.sidebarHint')}
            </p>
          </div>
          {onExpandToFullQueue && (
            <button
              type="button"
              aria-label={t('view.expandQueue')}
              title={t('view.expandQueue')}
              onClick={onExpandToFullQueue}
              className="shrink-0 w-7 h-7 flex items-center justify-center rounded-lg br-recessed hover:bg-br-overlay text-br-ink-2 hover:text-br-cyan-text transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="overflow-y-auto overscroll-contain flex-1 p-2.5">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={items.map((i) => i.id)}
              strategy={verticalListSortingStrategy}
            >
              <ul className="space-y-1.5">
                {items.map((item, idx) => (
                  <SortableQueueItem
                    key={item.id}
                    item={item}
                    index={idx}
                    totalCount={items.length}
                    isBusy={isBusy}
                    variant="sidebar"
                    hasActiveRoutine={hasActiveRoutine}
                    scheduleInfo={scheduleByItemId?.[item.id]}
                    isHovered={hoveredItemId === item.id}
                    onHoverItem={onHoverItem}
                    onMove={onMove}
                    onComplete={onComplete}
                    onOpenDetail={onOpenDetail}
                    onEdit={onEdit}
                    onDelete={onDelete}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        </div>
      </div>
    );
  }

  return (
    <section aria-label="Ordered Watch Queue" className="space-y-3">
      {!hideHeader && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-0.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <div className="flex items-center gap-2">
              <ListOrdered className="w-4 h-4 text-br-cyan-text shrink-0" />
              <h2 className="text-base font-semibold text-br-ink">
                {t('queue.title', { count: items.length })}
              </h2>
            </div>
            <span className="text-[11px] sm:text-xs text-br-ink-3">
              {hasActiveRoutine
                ? t('queue.syncedOrderHint')
                : t('queue.reorderHint')}
            </span>
          </div>
          {headerExtra}
        </div>
      )}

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
                variant="full"
                hasActiveRoutine={hasActiveRoutine}
                scheduleInfo={scheduleByItemId?.[item.id]}
                isHovered={hoveredItemId === item.id}
                onHoverItem={onHoverItem}
                onMove={onMove}
                onComplete={onComplete}
                onOpenDetail={onOpenDetail}
                onQuickStepEpisode={onQuickStepEpisode}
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
