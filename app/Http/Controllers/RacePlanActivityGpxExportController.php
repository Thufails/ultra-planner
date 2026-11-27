<?php

namespace App\Http\Controllers;

use App\Models\Route;
use App\Services\RacePlanCalculator;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;

class RacePlanActivityGpxExportController extends Controller
{
    public function __invoke(Route $route, RacePlanCalculator $calculator): StreamedResponse
    {
        $route->load(['routePoints', 'racePlan.stops.waypoint']);
        $plan = $route->racePlan;

        abort_if($plan === null, 422, 'Simpan race plan terlebih dahulu untuk membuat GPX simulasi.');
        abort_if($route->routePoints->count() < 2, 422, 'Rute membutuhkan sedikitnya dua titik lintasan.');
        abort_if($route->distance_meters === null || $route->distance_meters <= 0, 422, 'Jarak rute belum tersedia untuk membuat timestamp simulasi.');
        abort_if($plan->start_at === null || $plan->target_pace_seconds_per_km === null, 422, 'Lengkapi waktu mulai dan target pace pada race plan.');

        $points = $route->routePoints->values();
        abort_if($points->contains(fn ($point): bool => $point->distance_from_start_meters === null), 422, 'Jarak kumulatif titik rute belum lengkap.');
        $distances = $points->map(fn ($point): int => (int) ($point->distance_from_start_meters ?? 0))->all();
        $movingSeconds = $calculator->movingSecondsForDistances($plan, $route, $distances);
        $stops = $plan->stops
            ->map(fn ($stop): array => [
                'distance' => (int) ($stop->waypoint?->distance_meters ?? -1),
                'duration' => (int) $stop->stop_duration_seconds,
            ])
            ->filter(fn (array $stop): bool => $stop['distance'] >= 0 && $stop['duration'] > 0)
            ->sortBy('distance')
            ->values();

        $startAt = $plan->start_at->copy()->utc();
        $elapsedStopSeconds = 0;
        $stopIndex = 0;
        $currentSegment = null;
        $gpx = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
        $gpx .= "<gpx version=\"1.1\" creator=\"Ultra Planner — SIMULASI\" xmlns=\"http://www.topografix.com/GPX/1/1\">\n";
        $gpx .= '  <metadata><name>' . $this->escapeXml('SIMULASI - ' . $route->name) . "</name></metadata>\n";
        $gpx .= '  <trk><name>' . $this->escapeXml('SIMULASI - ' . $route->name) . "</name>\n";
        $gpx .= "    <type>TrailRun</type>\n";

        foreach ($points as $index => $point) {
            $latitude = (float) $point->latitude;
            $longitude = (float) $point->longitude;
            if (! $this->hasValidCoordinates($latitude, $longitude)) {
                continue;
            }

            $distance = $distances[$index];
            while (isset($stops[$stopIndex]) && $stops[$stopIndex]['distance'] < $distance) {
                $elapsedStopSeconds += $stops[$stopIndex]['duration'];
                $stopIndex++;
            }

            $segmentIndex = (int) ($point->track_segment_index ?? 0);
            if ($currentSegment !== $segmentIndex) {
                if ($currentSegment !== null) {
                    $gpx .= "    </trkseg>\n";
                }
                $gpx .= "    <trkseg>\n";
                $currentSegment = $segmentIndex;
            }

            $timestamp = $startAt->copy()
                ->addSeconds($movingSeconds[$index] + $elapsedStopSeconds)
                ->format('Y-m-d\\TH:i:s\\Z');
            $gpx .= '      <trkpt lat="' . $this->formatCoordinate($latitude) . '" lon="' . $this->formatCoordinate($longitude) . "\">\n";

            if ($point->elevation_meters !== null && is_numeric($point->elevation_meters) && is_finite((float) $point->elevation_meters)) {
                $gpx .= '        <ele>' . $this->formatCoordinate((float) $point->elevation_meters, 2) . "</ele>\n";
            }

            $gpx .= "        <time>{$timestamp}</time>\n      </trkpt>\n";
        }

        if ($currentSegment !== null) {
            $gpx .= "    </trkseg>\n";
        }
        $gpx .= "  </trk>\n</gpx>\n";

        $filename = Str::slug($route->name) ?: 'rute-' . $route->id;

        return response()->streamDownload(
            static function () use ($gpx): void {
                echo $gpx;
            },
            $filename . '-simulasi.gpx',
            [
                'Content-Type' => 'application/gpx+xml; charset=UTF-8',
                'Cache-Control' => 'private, no-store',
            ],
        );
    }

    private function formatCoordinate(float $value, int $precision = 7): string
    {
        return rtrim(rtrim(number_format($value, $precision, '.', ''), '0'), '.');
    }

    private function hasValidCoordinates(float $latitude, float $longitude): bool
    {
        return is_finite($latitude) && is_finite($longitude)
            && $latitude >= -90 && $latitude <= 90
            && $longitude >= -180 && $longitude <= 180;
    }

    private function escapeXml(string $value): string
    {
        return htmlspecialchars($value, ENT_XML1 | ENT_COMPAT | ENT_SUBSTITUTE, 'UTF-8');
    }
}
