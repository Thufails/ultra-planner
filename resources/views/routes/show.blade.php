@extends('layouts.app')

@section('title', $route->name . ' · Ultra Planner')

@section('content')
    @php
        $controlPoints = $route->routeControlPoints->map(fn ($point) => [
            'latitude' => (float) $point->latitude,
            'longitude' => (float) $point->longitude,
        ])->values();
        $trackPoints = $route->routePoints->map(fn ($point) => [
            'latitude' => (float) $point->latitude,
            'longitude' => (float) $point->longitude,
            'elevation_meters' => $point->elevation_meters === null ? null : (float) $point->elevation_meters,
            'distance_from_start_meters' => $point->distance_from_start_meters === null ? null : (int) $point->distance_from_start_meters,
            'track_segment_index' => (int) $point->track_segment_index,
        ])->values();
        $waypoints = $route->waypoints->map(fn ($waypoint) => [
            'id' => $waypoint->id,
            'sequence' => $waypoint->sequence,
            'distance_meters' => $waypoint->distance_meters,
            'latitude' => (float) $waypoint->latitude,
            'longitude' => (float) $waypoint->longitude,
            'name' => $waypoint->name,
            'waypoint_type' => $waypoint->waypoint_type,
            'notes' => $waypoint->notes,
        ])->values();
        $racePlan = $route->racePlan;
        $racePlanStops = $racePlan?->stops->keyBy('waypoint_id') ?? collect();
        $startAtLocal = $racePlan?->start_at?->setTimezone($racePlan->timezone)->format('Y-m-d\\TH:i');
        $startDate = $startAtLocal ? substr($startAtLocal, 0, 10) : '';
        $startTime = $startAtLocal ? substr($startAtLocal, 11, 5) : '';
        $paceSecondsPerKm = $racePlan?->target_pace_seconds_per_km ?? 360;
        $paceVariabilityPercent = $racePlan?->pace_variability_percent ?? 0;
    @endphp

    <section class="editor-heading">
        <div>
            <a class="back-link" href="{{ route('routes.index') }}">Kembali ke rute saya</a>
            <p class="eyebrow">ROUTE DETAILS</p>
            <h1>{{ $route->name }}</h1>
            <p class="page-subtitle">Diperbarui {{ $route->updated_at->format('d M Y, H:i') }}</p>
        </div>
        <div class="detail-page-actions">
            <a class="button button-secondary" href="{{ route('routes.export.gpx', $route) }}">Unduh GPX Rute</a>
            <a class="button button-secondary" data-race-plan-simulation-download href="{{ route('routes.race-plan.export.activity-gpx', $route) }}" @if (! $racePlan) hidden @endif>Unduh Simulasi GPX</a>
            <a class="button button-primary" href="{{ route('routes.edit', $route) }}">Edit rute</a>
        </div>
    </section>

    <section class="detail-stats">
        <article><span>Jarak lintasan</span><strong>{{ $route->distance_meters ? number_format($route->distance_meters / 1000, 1) . ' km' : 'Belum dihitung' }}</strong></article>
        <article><span>Perkiraan tanjakan</span><strong>{{ $route->elevation_gain_meters !== null ? '+' . number_format($route->elevation_gain_meters) . ' m' : '—' }}</strong></article>
        <article><span>Perkiraan turunan</span><strong>{{ $route->elevation_loss_meters !== null ? '−' . number_format($route->elevation_loss_meters) . ' m' : '—' }}</strong></article>
        <article><span>Titik kontrol</span><strong>{{ number_format($route->routeControlPoints->count()) }}</strong></article>
        <article><span>Titik lintasan</span><strong>{{ number_format($route->track_points_count) }}</strong></article>
    </section>

    <section class="elevation-panel detail-elevation-panel" aria-labelledby="elevation-heading">
        <div class="elevation-panel-heading">
            <h2 id="elevation-heading">Profil elevasi</h2>
            <div class="elevation-panel-meta">
                <p data-elevation-status role="status" aria-live="polite">
                    {{ $route->elevation_source ? 'Estimasi dari ' . $route->elevation_source . ' · Data terrain 30 m' : 'Rute ini belum memiliki data elevasi.' }}
                </p>
                <p class="elevation-gain-summary">Kenaikan elevasi <strong data-elevation-total-gain>{{ $route->elevation_gain_meters !== null ? number_format($route->elevation_gain_meters) . ' m' : '—' }}</strong></p>
            </div>
        </div>
        <div class="elevation-chart" data-elevation-chart role="img" aria-label="Grafik profil elevasi rute">
            <p>Profil elevasi belum tersedia untuk rute ini.</p>
        </div>
        <p class="elevation-disclaimer">Estimasi medan dari data terrain SRTM 30 m, bukan pengukuran GPS atau altimeter barometrik.</p>
    </section>

    <section class="route-planning-panel detail-planning-panel" aria-labelledby="detail-checkpoint-heading">
        <div class="route-planning-heading">
            <div>
                <h2 id="detail-checkpoint-heading">Checkpoint rute</h2>
                <p>Titik otomatis setiap 5 km dan titik finis.</p>
            </div>
            <strong data-checkpoint-count>Memuat…</strong>
        </div>
        <div class="checkpoint-list" data-checkpoint-list aria-live="polite">
            <p class="planning-empty">Checkpoint dihitung dari lintasan tersimpan.</p>
        </div>
    </section>

    <section class="route-planning-panel detail-planning-panel race-plan-panel" aria-labelledby="race-plan-heading">
        <div class="route-planning-heading">
            <div>
                <h2 id="race-plan-heading">Race plan dan estimasi waktu</h2>
                <p>Atur waktu mulai, pace, interval checkpoint, dan waktu berhenti di titik bantuan.</p>
            </div>
            <strong data-race-plan-total hidden></strong>
        </div>

        <form data-race-plan-form
              data-race-plan-exists="{{ $racePlan ? 'true' : 'false' }}"
              data-race-plan-url="{{ route('routes.race-plan.show', $route) }}">
            <div class="race-plan-fields">
                <label>Tanggal mulai
                    <input type="date" name="start_date" value="{{ $startDate }}" required>
                </label>
                <label>Jam mulai
                    <input type="time" name="start_time" value="{{ $startTime }}" required>
                </label>
                <div class="race-plan-pace-field">
                    <div class="race-plan-control-heading"><span>Target pace</span><output data-race-pace-label>{{ intdiv($paceSecondsPerKm, 60) }}:{{ str_pad((string) ($paceSecondsPerKm % 60), 2, '0', STR_PAD_LEFT) }} min/km</output></div>
                    <input type="range" name="target_pace_seconds_per_km" min="180" max="1800" step="5" value="{{ $paceSecondsPerKm }}" required aria-label="Target pace dalam detik per kilometer">
                </div>
                <label class="race-plan-variability-field">Variasi pace
                    <div class="race-plan-variability-control"><input type="range" name="pace_variability_percent" min="0" max="50" step="1" value="{{ $paceVariabilityPercent }}" aria-label="Variasi pace dalam persen"><output data-race-variability-label>{{ $paceVariabilityPercent }}%</output></div>
                    <small>0% menjaga pace stabil; angka lebih besar membuat pace naik-turun per segmen. Rata-rata tetap target.</small>
                </label>
                <label>Interval checkpoint
                    <div class="race-plan-interval-input"><input type="number" name="checkpoint_interval_km" min="0.5" max="100" step="0.5" value="{{ number_format(($racePlan?->checkpoint_interval_meters ?? 5000) / 1000, 1, '.', '') }}" required><span>km</span></div>
                </label>
                <input type="hidden" name="timezone" value="{{ $racePlan?->timezone ?? 'Asia/Jakarta' }}">
            </div>

            <div class="race-plan-stops">
                <h3>Rencana berhenti</h3>
                @if ($route->waypoints->isEmpty())
                    <p class="planning-empty">Tambahkan Water station, Food station, atau Checkpoint pada menu edit rute untuk mengatur durasi berhenti.</p>
                @else
                    <div class="race-plan-stop-list">
                        @foreach ($route->waypoints as $waypoint)
                            @php $plannedStop = $racePlanStops->get($waypoint->id); @endphp
                            <label class="race-plan-stop-row">
                                <input type="checkbox" data-race-stop-waypoint value="{{ $waypoint->id }}" @checked($plannedStop)>
                                <span class="race-plan-stop-name"><strong>{{ $waypoint->name }}</strong><small>{{ $waypoint->waypoint_type === 'water_refill' ? 'Water station' : ($waypoint->waypoint_type === 'food_stop' ? 'Food station' : 'Checkpoint') }} · {{ $waypoint->distance_meters !== null ? number_format($waypoint->distance_meters / 1000, 1) . ' km' : 'Jarak belum tersedia' }}</small></span>
                                <span class="race-plan-stop-duration"><input type="number" data-race-stop-minutes min="0" max="1440" step="1" value="{{ $plannedStop ? (int) ceil($plannedStop->stop_duration_seconds / 60) : 5 }}" aria-label="Durasi berhenti di {{ $waypoint->name }} dalam menit"> menit</span>
                            </label>
                        @endforeach
                    </div>
                @endif
            </div>

            <div class="race-plan-actions">
                <button class="button button-primary" type="submit" data-race-plan-save>{{ $racePlan ? 'Perbarui race plan' : 'Simpan race plan' }}</button>
                <button class="button button-secondary" type="button" data-race-plan-delete @disabled(! $racePlan) @if (! $racePlan) hidden @endif>Hapus race plan</button>
                <p class="race-plan-message" data-race-plan-message role="status" aria-live="polite"></p>
            </div>
        </form>

        <div class="race-plan-estimate" data-race-plan-estimate hidden>
            <div class="race-plan-summary" data-race-plan-summary></div>
            <div class="race-plan-table-wrap">
                <table class="race-plan-table">
                    <thead><tr><th>Titik</th><th>Jarak</th><th>ETA tiba</th><th>Berangkat</th><th>Berhenti</th></tr></thead>
                    <tbody data-race-plan-schedule></tbody>
                </table>
            </div>
            <p class="race-plan-disclaimer">Estimasi memakai pola variasi pace simulasi dan durasi berhenti yang kamu masukkan; belum menyesuaikan medan. GPX Rute tidak memuat waktu. GPX Simulasi memakai timestamp perkiraan dan akan terbaca sebagai aktivitas, bukan rekaman lari nyata. Tanggal mulai di masa depan mungkin ditolak oleh layanan tujuan.</p>
        </div>
    </section>

    <section class="route-planning-panel detail-planning-panel" aria-labelledby="detail-waypoint-heading">
        <div class="route-planning-heading">
            <div>
                <h2 id="detail-waypoint-heading">Titik penting</h2>
                <p>Lokasi bantuan dan penanda lain pada rute.</p>
            </div>
            <a class="button button-secondary" href="{{ route('routes.edit', $route) }}">Tambah / kelola titik</a>
        </div>
        <div class="waypoint-list" data-waypoint-list aria-live="polite">
            <p class="planning-empty">Belum ada titik penting pada rute ini.</p>
        </div>
    </section>

    <section class="detail-map-card">
        <div id="route-viewer-map" class="detail-map" aria-label="Peta rute"></div>
        <p class="map-note">
            @if ($route->routing_mode === 'foot')
                Rute mengikuti jalur pejalan kaki OpenStreetMap melalui FOSSGIS. Permintaan koordinat dicatat pada log layanan.
            @else
                Rute menghubungkan titik kontrol secara langsung.
            @endif
            <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Perbaiki data peta</a> · © OpenStreetMap contributors.
        </p>
    </section>
@endsection

@push('scripts')
    <script>
        window.routeViewerConfig = @js([
            'initialCenter' => [-2.5, 118],
            'initialZoom' => 5,
            'controlPoints' => $controlPoints,
            'routePoints' => $trackPoints,
            'elevationSource' => $route->elevation_source,
            'waypoints' => $waypoints,
            'checkpointsUrl' => route('routes.checkpoints.index', $route),
            'racePlanUrl' => route('routes.race-plan.show', $route),
        ]);
    </script>
@endpush
