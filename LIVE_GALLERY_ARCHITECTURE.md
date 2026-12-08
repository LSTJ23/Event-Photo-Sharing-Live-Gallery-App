# Live Gallery Display Sync - Visual Architecture

## System Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           PRESENTATION SYSTEM                               │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │  ADMIN/ORGANIZER BROWSER                                            │   │
│  │  ┌────────────────────────────────────────────────────────────────┐ │   │
│  │  │ Presenter View: /display/[eventId]                            │ │   │
│  │  │                                                                │ │   │
│  │  │  [Next Photo] [Play/Pause] [Grid/Slideshow] [Exit]           │ │   │
│  │  │  Current Photo ► Photo 1 of 15                                │ │   │
│  │  │  Next: Photo 2                                                │ │   │
│  │  │  [Thumbnail strip with all 15 photos]                        │ │   │
│  │  └────────────────────────────────────────────────────────────────┘ │   │
│  │          ↓                           ↓                             │   │
│  │  ┌────────────────────┐  ┌───────────────────────────────────┐  │   │
│  │  │ BroadcastChannel   │  │   useDisplaySync Hook             │  │   │
│  │  │ (Audience Screen)  │  │   - Monitors state changes        │  │   │
│  │  │                    │  │   - Debounces for 500ms           │  │   │
│  │  │ Same browser only  │  │   - Sends to Supabase Realtime   │  │   │
│  │  └────────────────────┘  └───────────────────────────────────┘  │   │
│  │          ↓                           ↓                             │   │
│  │  ┌────────────────────┐  ┌───────────────────────────────────┐  │   │
│  │  │ Audience Screen    │  │  Supabase Realtime                │  │   │
│  │  │ /display/.../screen│  │  broadcast to all listeners        │  │   │
│  │  │                    │  │                                    │  │   │
│  │  │ Same window/device │  │  Reaches:                          │  │   │
│  │  │ No network needed  │  │  - Different devices              │  │   │
│  │  │ Instant sync       │  │  - Different networks             │  │   │
│  │  │ 0ms latency        │  │  - Multiple concurrent users       │  │   │
│  │  └────────────────────┘  │  500-700ms latency                 │  │   │
│  │          ↓                └───────────────────────────────────┘  │   │
│  │  ┌────────────────────┐                 ↓                       │   │
│  │  │ Big Projector/TV   │          ┌──────────────────┐           │   │
│  │  │ Shows Full Screen  │          │ Supabase Table   │           │   │
│  │  │ Photo Display      │          │ display_state    │           │   │
│  │  └────────────────────┘          │                  │           │   │
│  │                                  │ event_id: UUID   │           │   │
│  └──────────────────────────────────│ photo_id: UUID   │───────────┘   │
│                                     │ view: string     │                │
│                                     │ playing: bool    │                │
│                                     │ interval_ms: int │                │
│                                     │ updated_at: ts   │                │
│                                     └──────────────────┘                │
│                                            ↓                             │
│                                    Real-time Broadcast                   │
│                                    (WebSocket via                        │
│                                     Supabase Realtime)                   │
└──────────────────────────────────────────│──────────────────────────────┘
                                           │
        ┌──────────────────────────────────│──────────────────────────────┐
        │                                  ↓                              │
        │                        ┌─────────────────┐                      │
        │                        │  PARTICIPANTS   │                      │
        │                        │  (Different     │                      │
        │                        │   Devices)      │                      │
        │                        └─────────────────┘                      │
        │                                  ↓                              │
        │  ┌───────────────────────────────│───────────────────────────┐ │
        │  │ PARTICIPANT BROWSER           │                           │ │
        │  │ ┌─────────────────────────────┴───────────────────────┐  │ │
        │  │ │ Event Gallery: /e/[eventId]/gallery                │  │ │
        │  │ │                                                      │  │ │
        │  │ │ [All Photos] [Live Gallery]  ◄─ Click to view Live   │  │ │
        │  │ │ ┌────────────────────────────────────────────────┐  │  │ │
        │  │ │ │ LiveSlideshow Component                        │  │  │ │
        │  │ │ │                                                 │  │  │ │
        │  │ │ │ ┌──────────────────────────────────────────┐  │  │  │ │
        │  │ │ │ │ useDisplayListener Hook                 │  │  │  │ │
        │  │ │ │ │ - Subscribes to Supabase Realtime       │  │  │  │ │
        │  │ │ │ │ - Fetches initial state                 │  │  │  │ │
        │  │ │ │ │ - Updates when presenter changes photo  │  │  │  │ │
        │  │ │ │ │ - Falls back to auto-advance if offline  │  │  │  │ │
        │  │ │ │ └──────────────────────────────────────────┘  │  │  │ │
        │  │ │ │                 ↓                             │  │  │ │
        │  │ │ │ ┌──────────────────────────────────────────┐  │  │  │ │
        │  │ │ │ │ Current Photo Display                    │  │  │  │ │
        │  │ │ │ │                                          │  │  │  │ │
        │  │ │ │ │ Shows: Photo shared by [Name]           │  │  │  │ │
        │  │ │ │ │ Status: LIVE  ◄─ Shows when synced      │  │  │  │ │
        │  │ │ │ │                                          │  │  │  │ │
        │  │ │ │ │ Updates when:                            │  │  │  │ │
        │  │ │ │ │ • Presenter clicks Next/Previous         │  │  │  │ │
        │  │ │ │ │ • Presenter changes playback speed       │  │  │  │ │
        │  │ │ │ │ • Participant joins mid-presentation     │  │  │  │ │
        │  │ │ │ │                                          │  │  │  │ │
        │  │ │ │ │ Falls back to auto-advance every 4s:     │  │  │  │ │
        │  │ │ │ │ • When presenter closes display          │  │  │  │ │
        │  │ │ │ │ • When no presenter ever opens           │  │  │  │ │
        │  │ │ │ └──────────────────────────────────────────┘  │  │  │ │
        │  │ │ └────────────────────────────────────────────────┘  │  │ │
        │  │ └─────────────────────────────────────────────────────┘  │ │
        │  └───────────────────────────────────────────────────────────┘ │
        │                                                                 │
        │  Multiple participants can watch simultaneously ──────────────┐│
        │  All see the same photo at the same time                     ││
        └──────────────────────────────────────────────────────────────┘│
                                                                        │
           ┌────────────────────────────────────────────────────────────┘
           │
        ┌──▼───────────────────────────────────────────────────┐
        │ PARTICIPANT 2 BROWSER                               │
        │ Sees: Same photo as Participant 1                   │
        │ No coordination needed - Supabase handles it         │
        └──────────────────────────────────────────────────────┘
```

## Data Flow Sequence

```
Timeline of Presenter Clicking "Next Photo"

Presenter                  Supabase             Participant
   │                          │                      │
   │  Click "Next"             │                      │
   ├─ State updates            │                      │
   │  (currentPhoto changes)    │                      │
   │                            │                      │
   │  useDisplaySync triggers   │                      │
   │  (dependency array sees    │                      │
   │   current changed)         │                      │
   │                            │                      │
   │  Debounce timer starts     │                      │
   │  (wait 500ms...)           │                      │
   │                            │                      │
   │  [500ms passes]            │                      │
   │                            │                      │
   │  Upsert to database ──────►│                      │
   │  (currentPhotoId: "photo5")│ INSERT/UPDATE        │
   │                            │ display_state        │
   │                            │                      │
   │                            │ Realtime broadcast   │
   │                            ├─────────────────────►│
   │                            │ UPDATE event         │
   │                            │ {photo_id: "photo5"} │
   │                            │                      │
   │                            │                 Listener
   │                            │                 receives
   │                            │                 update
   │                            │
   │                            │                 Finds photo
   │                            │                 in recent 20
   │                            │
   │                            │                 setIndex()
   │                            │                 triggers
   │                            │                 re-render
   │                            │
   │                            │                 ✓ Photo
   │                            │                 updated!
   │                            │                      │
   
Total Time: ~600-700ms (500ms debounce + network)

User Experience: Smooth, natural-feeling sync
Next/Previous navigation feels responsive on presenter side
Participant sees update with minimal delay
```

## State Transitions

```
Presenter Side:
┌─────────┐
│ Idle    │  User clicks "Next"
└────┬────┘  
     │
     ▼
┌─────────────────────────┐
│ State Updated           │  currentPhoto = photo2
│ BroadcastChannel sent   │  Audience screen updates
└────┬────────────────────┘  (if opened)
     │
     ▼
┌──────────────────────────────────┐
│ useDisplaySync Debounce Timer    │  Wait 500ms
│ Collecting changes               │  (in case more changes)
└────┬─────────────────────────────┘
     │
     ▼
┌──────────────────────────────────┐
│ Supabase Upsert                  │  Send currentPhotoId
│ display_state table              │  to database
└────┬─────────────────────────────┘
     │
     ▼
┌──────────────────────────────────┐
│ Database Updated                 │  Realtime broadcasts
│ Waiting for next change          │  to all subscribers
└──────────────────────────────────┘


Participant Side:
┌─────────────────────────────┐
│ Realtime Subscription       │
│ Listening for updates       │
│ Current state: photo1       │
└────┬────────────────────────┘
     │
     ▼  (Realtime message received)
┌─────────────────────────────┐
│ onStateChange callback      │  currentPhotoId: photo2
└────┬────────────────────────┘
     │
     ▼
┌─────────────────────────────┐
│ Find photo in recent 20     │  Search for photo2
└────┬────────────────────────┘
     │
     ▼
┌─────────────────────────────┐
│ setIndex(foundIndex)        │  Update component state
└────┬────────────────────────┘
     │
     ▼
┌─────────────────────────────┐
│ Re-render with new photo    │  User sees photo2
│ Show LIVE badge             │  Synced with presenter!
└─────────────────────────────┘
```

## Key Interactions

### When Presenter is Active
```
Presenter Shows Photo 5
       ↓
useDisplaySync sends to Supabase
       ↓
Realtime notifies all participants
       ↓
LiveSlideshow finds photo 5 in recent 20
       ↓
All participants see Photo 5
       ↓
Auto-advance is DISABLED
       ↓
Waits for next presenter action
```

### When No Presenter
```
No display_state found (or timeout)
       ↓
displayState = null in LiveSlideshow
       ↓
Auto-advance timer starts
       ↓
Every 4 seconds: index++
       ↓
Photo cycles through recent 20 photos
```

### When Presenter Goes Offline
```
Presenter closes /display/[eventId]
       ↓
useDisplaySync cleanup runs
       ↓
No more updates to Supabase
       ↓
After ~5 seconds, participant detects no update
       ↓
Realtime subscription may time out OR
displayState remains but participant timer triggers
       ↓
Auto-advance resumes every 4 seconds
```

## Network Efficiency

```
Rapid Photo Navigation:

Without Debouncing:
Presenter clicks: Next 10 times in 500ms
Database writes: 10
Network packets: 10
Realtime messages: 10 per participant

With 500ms Debouncing:
Presenter clicks: Next 10 times in 500ms
Database writes: 1 (last state only)
Network packets: 1
Realtime messages: 1 per participant

SAVINGS: 90% reduction in network load
```

## Browser Compatibility

✅ Works with:
- Chrome/Chromium (Realtime + BroadcastChannel)
- Firefox (Realtime + BroadcastChannel)
- Safari (Realtime + BroadcastChannel)
- Edge (Realtime + BroadcastChannel)
- Mobile browsers (Realtime, no BroadcastChannel needed)

✅ Fallback:
- If BroadcastChannel not available: audience screen still works with Realtime
- If Realtime fails: gallery falls back to auto-advance
