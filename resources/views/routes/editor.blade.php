@extends('layouts.app')

@php
    $isEditing = $route !== null;
    $controlPoints = $route
        ? $route->routeControlPoints->map(fn ($point) => [
            'latitude' => (float) $point->latitude,
            'longitude' => (float) $point->longitude,
        ])->values()
        : [];
    $trackPoints = $route
        ? $route->routePoints->map(fn ($point) => [
            'latitude' => (float) $point->latitude,
            'longitude' => (float) $point->longitude,
            'elevation_meters' => $point->elevation_meters === null ? null : (float) $point->elevation_meters,
            'distance_from_start_meters' => $point->distance_from_start_meters === null ? null : (int) $point->distance_from_start_meters,
            'track_segment_index' => (int) $point->track_segment_index,
        ])->values()
        : [];
    $waypoints = $route
        ? $route->waypoints->map(fn ($waypoint) => [
            'id' => $waypoint->id,
            'sequence' => $waypoint->sequence,
            'distance_meters' => $waypoint->distance_meters,
            'latitude' => (float) $waypoint->latitude,
            'longitude' => (float) $waypoint->longitude,
            'name' => $waypoint->name,
            'waypoint_type' => $waypoint->waypoint_type,
            'notes' => $waypoint->notes,
        ])->values()
        : [];
    $racePlan = $route?->racePlan;
    $racePlanStops = $racePlan?->stops->keyBy('waypoint_id') ?? collect();
    $racePlanStartAt = $racePlan?->start_at?->setTimezone($racePlan->timezone)->format('Y-m-d\\TH:i');
    $racePlanPaceSeconds = $racePlan?->target_pace_seconds_per_km ?? 360;
    $racePlanVariabilityPercent = $racePlan?->pace_variability_percent ?? 0;
    $racePlanDate = $racePlanStartAt ? substr($racePlanStartAt, 0, 10) : '';
    $racePlanTime = $racePlanStartAt ? substr($racePlanStartAt, 11, 5) : '';
@endphp

@section('title', ($isEditing ? 'Edit Rute' : 'Buat Rute') . ' · Ultra Planner')

@section('content')
    <section class="editor-heading">
        <div>
            <a class="back-link" href="{{ route('routes.index') }}">Kembali ke rute saya</a>
            <p class="eyebrow">ROUTE BUILDER / {{ $isEditing ? 'EDIT' : 'RUTE BARU' }}</p>
            <h1>{{ $isEditing ? 'Edit rute' : 'Rancang rute' }}</h1>
            <p class="page-subtitle">Klik peta untuk menambahkan titik kontrol. Geser marker untuk mengubah posisinya.</p>
        </div>
        @if ($isEditing)
            <a class="button button-secondary" href="{{ route('routes.show', $route) }}">Lihat rute</a>
        @endif
    </section>

    <section class="editor-card" data-route-editor>
        <div class="editor-toolbar">
            <div class="route-name-field">
                <label for="route-name">Nama rute</label>
                <input id="route-name" name="name" type="text" maxlength="150" required
                    placeholder="Contoh: Long run Minggu pagi" value="{{ $route?->name ?? '' }}">
            </div>
            <div class="toolbar-actions">
                <button class="button button-secondary" type="button" data-locate>◎ Lokasi saya</button>
                <button class="button button-secondary" type="button" data-undo disabled>Undo</button>
                <button class="button button-quiet" type="button" data-clear disabled>Hapus semua</button>
                <button class="button button-secondary" type="button" data-save-export>Simpan &amp; unduh GPX Rute</button>
                <button class="button button-primary" type="button" data-save>
                    {{ $isEditing ? 'Simpan perubahan' : 'Simpan rute' }}
                </button>
            </div>
        </div>

        <div class="location-search-row">
            <form class="location-search" data-location-search role="search">
                <label class="location-search-label" for="location-query">Cari daerah atau tempat</label>
                <div class="location-search-controls">
                    <span class="location-search-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg></span>
                    <input id="location-query" name="q" type="search" maxlength="120" autocomplete="off"
                        placeholder="Contoh: Kota Batu, Jawa Timur" aria-controls="location-search-results">
                    <button class="button button-primary" type="submit" data-location-search-button>Cari</button>
                    <div class="location-search-results" id="location-search-results" data-location-search-results role="listbox" aria-label="Hasil pencarian lokasi" hidden></div>
                </div>
                <div class="location-search-meta">
                    <p data-location-search-status role="status" aria-live="polite">Pencarian dikirim ke Nominatim; hasilnya tidak ditambahkan sebagai titik rute.</p>
                    <small>Gunakan nama daerah atau tempat umum · Data © OpenStreetMap contributors</small>
                </div>
            </form>
        </div>

        <div class="route-metrics" aria-live="polite">
            <article class="metric-card">
                <span class="metric-icon metric-icon-distance" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M4 17.5c2.5-5 5.5-7.5 8-6s4.5 3 8-5"/><circle cx="4" cy="17.5" r="1.5"/><circle cx="20" cy="6.5" r="1.5"/></svg></span>
                <span class="metric-copy">
                    <strong data-distance>0.0 km</strong>
                    <small data-distance-label>perkiraan jarak garis</small>
                </span>
            </article>
            <article class="metric-card">
                <span class="metric-icon metric-icon-points" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2"/><path d="M12 2v2.5M22 12h-2.5M12 22v-2.5M2 12h2.5"/></svg></span>
                <span class="metric-copy">
                    <strong data-point-count>0</strong>
                    <small>titik kontrol</small>
                </span>
            </article>
            <article class="metric-card">
                <span class="metric-icon metric-icon-gain" aria-hidden="true">+</span>
                <span class="metric-copy">
                    <strong data-elevation-gain>{{ $route?->elevation_gain_meters !== null ? '+' . number_format($route->elevation_gain_meters) . ' m' : '—' }}</strong>
                    <small>perkiraan tanjakan</small>
                </span>
            </article>
            <article class="metric-card">
                <span class="metric-icon metric-icon-loss" aria-hidden="true">−</span>
                <span class="metric-copy">
                    <strong data-elevation-loss>{{ $route?->elevation_loss_meters !== null ? '−' . number_format($route->elevation_loss_meters) . ' m' : '—' }}</strong>
                    <small>perkiraan turunan</small>
                </span>
            </article>
        </div>

        <div class="routing-options">
            <label class="routing-toggle">
                <input type="checkbox" data-follow-roads @checked($route?->routing_mode === 'foot')>
                <span class="routing-toggle-track" aria-hidden="true"></span>
                <span class="routing-toggle-copy">
                    <strong>Ikuti jalan</strong>
                    <small>Hitung jalur pejalan kaki di antara titik kontrol</small>
                </span>
            </label>
            <div class="routing-status" data-routing-status role="status" aria-live="polite">
                {{ $route?->routing_mode === 'foot' ? 'Jalur tersimpan mengikuti jalan.' : 'Garis lurus antar titik kontrol.' }}
            </div>
            <div class="route-alternatives" data-route-alternatives hidden aria-label="Pilihan jalur"></div>
        </div>

        <div class="route-builder-workspace">
            <div class="route-builder-map-column">
                <div class="map-frame">
                    <div id="route-map" aria-label="Peta untuk menggambar rute"></div>
                    <div class="map-legend">
                        <span><i class="legend-dot legend-start"></i> Mulai</span>
                        <span><i class="legend-dot legend-control"></i> Titik kontrol</span>
                        <span><i class="legend-dot legend-finish"></i> Selesai</span>
                    </div>
                </div>

                <section class="route-planning-panel builder-checkpoint-panel" aria-labelledby="checkpoint-heading">
                    <div class="route-planning-heading">
                        <div>
                            <h2 id="checkpoint-heading">Checkpoint rute</h2>
                            <p>Titik otomatis setiap 5 km dan satu titik finis, dihitung dari panjang lintasan.</p>
                        </div>
                        <strong data-checkpoint-count>0 checkpoint</strong>
                    </div>
                    <div class="checkpoint-list" data-checkpoint-list aria-live="polite">
                        <p class="planning-empty">Checkpoint akan muncul setelah rute memiliki jarak.</p>
                    </div>
                </section>
            </div>

            <section class="route-planning-panel editor-race-plan-panel" data-editor-race-plan aria-labelledby="editor-race-plan-heading">
            <div class="route-planning-heading">
                <div>
                    <h2 id="editor-race-plan-heading">Race plan dan estimasi waktu</h2>
                    <p>Atur waktu, pace, dan checkpoint rute.</p>
                </div>
                <strong data-editor-race-total>Isi waktu mulai untuk melihat estimasi.</strong>
            </div>

            <div class="race-plan-fields">
                <label>Tanggal mulai
                    <input type="date" data-editor-race-date value="{{ $racePlanDate }}">
                </label>
                <label>Jam mulai
                    <input type="time" data-editor-race-time value="{{ $racePlanTime }}">
                </label>
                <div class="race-plan-pace-field">
                    <div class="race-plan-control-heading"><span>Target pace</span><output data-editor-race-pace-label>{{ intdiv($racePlanPaceSeconds, 60) }}:{{ str_pad((string) ($racePlanPaceSeconds % 60), 2, '0', STR_PAD_LEFT) }} min/km</output></div>
                    <input type="range" data-editor-race-pace min="180" max="1800" step="5" value="{{ $racePlanPaceSeconds }}" aria-label="Target pace dalam detik per kilometer">
                </div>
                <label class="race-plan-variability-field">Variasi pace
                    <div class="race-plan-variability-control"><input type="range" data-editor-race-variability min="0" max="50" step="1" value="{{ $racePlanVariabilityPercent }}" aria-label="Variasi pace dalam persen"><output data-editor-race-variability-label>{{ $racePlanVariabilityPercent }}%</output></div>
                    <small>0% menjaga pace stabil; angka lebih besar membuat pace naik-turun per segmen. Rata-rata tetap target.</small>
                </label>
                <label>Interval checkpoint
                    <div class="race-plan-interval-input"><input type="number" data-editor-race-interval min="0.5" max="100" step="0.5" value="{{ number_format(($racePlan?->checkpoint_interval_meters ?? 5000) / 1000, 1, '.', '') }}"><span>km</span></div>
                </label>
                <input type="hidden" data-editor-race-timezone value="{{ $racePlan?->timezone ?? 'Asia/Jakarta' }}">
            </div>

            <div class="race-plan-stops">
                <h3>Rencana berhenti</h3>
                @if ($route?->waypoints->isEmpty() ?? true)
                    <p class="planning-empty">Belum ada titik penting. Setelah rute tersimpan, tambahkan waypoint saat edit rute untuk mengatur durasi berhenti.</p>
                @else
                    <div class="race-plan-stop-list">
                        @foreach ($route->waypoints as $waypoint)
                            @php $plannedStop = $racePlanStops->get($waypoint->id); @endphp
                            <label class="race-plan-stop-row" data-editor-race-stop-row>
                                <input type="checkbox" data-editor-race-stop value="{{ $waypoint->id }}" @checked($plannedStop)>
                                <span class="race-plan-stop-name"><strong>{{ $waypoint->name }}</strong><small>{{ $waypoint->waypoint_type === 'water_refill' ? 'Water station' : ($waypoint->waypoint_type === 'food_stop' ? 'Food station' : 'Checkpoint') }} · {{ $waypoint->distance_meters !== null ? number_format($waypoint->distance_meters / 1000, 1) . ' km' : 'Jarak belum tersedia' }}</small></span>
                                <span class="race-plan-stop-duration"><input type="number" data-editor-race-stop-minutes min="0" max="1440" step="1" value="{{ $plannedStop ? (int) ceil($plannedStop->stop_duration_seconds / 60) : 5 }}" aria-label="Durasi berhenti di {{ $waypoint->name }} dalam menit"> menit</span>
                            </label>
                        @endforeach
                    </div>
                @endif
            </div>

            <div class="race-plan-estimate editor-race-preview" data-editor-race-preview hidden>
                <div class="race-plan-summary" data-editor-race-summary></div>
                <div class="race-plan-table-wrap" data-editor-race-table hidden>
                    <table class="race-plan-table">
                        <thead><tr><th>Titik</th><th>Jarak</th><th>ETA tiba</th><th>Berangkat</th><th>Berhenti</th></tr></thead>
                        <tbody data-editor-race-schedule></tbody>
                    </table>
                </div>
                <p class="race-plan-disclaimer">Estimasi mengikuti pola variasi pace yang dipilih dan durasi berhenti, belum menyesuaikan medan. GPX Rute tidak memuat timestamp; GPX Simulasi tersedia setelah rute dan race plan disimpan.</p>
            </div>
            </section>
        </div>

        @if ($isEditing)
            <section class="route-planning-panel waypoint-panel" aria-labelledby="waypoint-heading">
                <div class="route-planning-heading">
                    <div>
                        <h2 id="waypoint-heading">Titik penting</h2>
                        <p>Tambahkan water station, checkpoint, atau food station ke rute tersimpan.</p>
                    </div>
                </div>
                <div class="waypoint-form" data-waypoint-form>
                    <label>Nama titik
                        <input type="text" maxlength="120" data-waypoint-name placeholder="Contoh: Pos air km 5">
                    </label>
                    <label>Jenis
                        <select data-waypoint-type>
                            <option value="water_refill">Water station</option>
                            <option value="checkpoint">Checkpoint</option>
                            <option value="food_stop">Food station</option>
                        </select>
                    </label>
                    <label class="waypoint-notes-field">Catatan
                        <input type="text" maxlength="5000" data-waypoint-notes placeholder="Catatan opsional">
                    </label>
                    <button class="button button-secondary" type="button" data-pick-waypoint disabled>Pilih lokasi di peta</button>
                    <span class="waypoint-selection" data-waypoint-selection>Isi nama, lalu pilih lokasi</span>
                    <button class="button button-secondary button-small" type="button" data-retry-waypoint hidden>Coba simpan lagi</button>
                </div>
                <p class="waypoint-help" data-waypoint-help>Isi nama dan jenis, lalu pilih lokasi di peta. Klik peta akan langsung menyimpan titik.</p>
                <div class="waypoint-list" data-waypoint-list aria-live="polite">
                    <p class="planning-empty">Belum ada titik penting.</p>
                </div>
            </section>
        @endif

        <section class="elevation-panel" aria-labelledby="elevation-heading">
            <div class="elevation-panel-heading">
                <h2 id="elevation-heading">Profil elevasi</h2>
                <div class="elevation-panel-meta">
                    <p data-elevation-status role="status" aria-live="polite">
                        {{ $route?->elevation_source ? 'Estimasi dari ' . $route->elevation_source . ' · Data terrain 30 m' : 'Gambar rute untuk melihat perkiraan tanjakan dan turunan.' }}
                    </p>
                    <p class="elevation-gain-summary">Kenaikan elevasi <strong data-elevation-total-gain>—</strong></p>
                </div>
            </div>
            <div class="elevation-chart" data-elevation-chart role="img" aria-label="Grafik profil elevasi rute">
                <p>Profil elevasi akan tampil setelah rute memiliki sedikitnya dua titik.</p>
            </div>
            <p class="elevation-disclaimer">Estimasi terrain SRTM 30 m melalui OpenTopoData, bukan pengukuran GPS atau altimeter barometrik. Koordinat rute dikirim ke layanan tersebut untuk mengambil sampel elevasi.</p>
        </section>

        <div class="editor-footer">
            <p class="map-note" data-map-note>Rute dihitung dari titik kontrol. Saat Ikuti jalan aktif, koordinat dikirim dan dicatat pada log layanan routing FOSSGIS. <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Perbaiki data peta</a> · © OpenStreetMap contributors.</p>
            <p class="form-message" data-form-message role="status" aria-live="polite"></p>
        </div>
    </section>
@endsection

@push('scripts')
    <script>
        window.routeEditorConfig = @js([
            'mode' => $isEditing ? 'edit' : 'create',
            'routeId' => $route?->id,
            'storeUrl' => route('routes.store'),
            'updateUrl' => $route ? route('routes.update', $route) : null,
            'updateUrlTemplate' => url('/routes/__ROUTE_ID__'),
            'gpxUrlTemplate' => url('/routes/__ROUTE_ID__/export/gpx'),
            'searchUrl' => route('routes.location-search'),
            'previewUrl' => route('routes.preview'),
            'elevationUrl' => route('routes.elevation-preview'),
            'showUrlTemplate' => url('/routes/__ROUTE_ID__'),
            'waypointsUrlTemplate' => url('/routes/__ROUTE_ID__/waypoints'),
            'initialCenter' => [-2.5, 118],
            'initialZoom' => 5,
            'controlPoints' => $controlPoints,
            'routePoints' => $trackPoints,
            'waypoints' => $waypoints,
            'routingMode' => $route?->routing_mode ?? 'direct',
            'distanceMeters' => $route?->distance_meters,
            'elevationGainMeters' => $route?->elevation_gain_meters,
            'elevationLossMeters' => $route?->elevation_loss_meters,
            'elevationSource' => $route?->elevation_source,
            'racePlanExists' => $racePlan !== null,
        ]);
    </script>
@endpush
