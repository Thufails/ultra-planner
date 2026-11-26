<?php

namespace App\Services;

use App\Models\RacePlan;
use App\Models\Route;
use Carbon\CarbonImmutable;
use InvalidArgumentException;

class RacePlanCalculator
{
    public function __construct(private readonly CheckpointGenerator $checkpointGenerator) {}

    /**
     * Build a distance-and-pace schedule. Terrain is deliberately not used to
     * adjust pace, so the result remains an estimate rather than a prediction.
     *
     * @return array<string, mixed>
     */
    public function calculate(RacePlan $racePlan, Route $route): array
    {
        if ($racePlan->start_at === null || $racePlan->target_pace_seconds_per_km === null) {
            throw new InvalidArgumentException('Waktu mulai dan target pace harus diisi untuk menghitung jadwal.');
        }

        $points = $route->routePoints;
        $distanceMeters = (int) ($route->distance_meters ?? $points->last()?->distance_from_start_meters ?? 0);

        if ($points->count() < 2 || $distanceMeters <= 0) {
            throw new InvalidArgumentException('Rute perlu memiliki lintasan dengan jarak sebelum ETA dapat dihitung.');
        }

        $intervalMeters = max(1, (int) $racePlan->checkpoint_interval_meters);
        $generated = $this->checkpointGenerator->generate($points, $distanceMeters, $intervalMeters);
        $events = [];

        foreach ($generated['checkpoints'] as $checkpoint) {
            $distance = (int) $checkpoint['distance_meters'];
            $events[$distance] ??= [
                'kind' => $checkpoint['kind'],
                'distance_meters' => $distance,
                'name' => $checkpoint['kind'] === 'finish' ? 'Finis' : 'Checkpoint',
                'latitude' => $checkpoint['latitude'],
                'longitude' => $checkpoint['longitude'],
                'stops' => [],
            ];
        }

        foreach ($racePlan->stops as $stop) {
            $waypoint = $stop->waypoint;
            $distance = $waypoint?->distance_meters;

            if ($waypoint === null || $distance === null || $distance < 0 || $distance > $distanceMeters) {
                continue;
            }

            $distance = (int) $distance;
            $events[$distance] ??= [
                'kind' => 'stop',
                'distance_meters' => $distance,
                'name' => $waypoint->name,
                'latitude' => (float) $waypoint->latitude,
                'longitude' => (float) $waypoint->longitude,
                'stops' => [],
            ];
            $events[$distance]['stops'][] = [
                'waypoint_id' => $waypoint->id,
                'name' => $waypoint->name,
                'waypoint_type' => $waypoint->waypoint_type,
                'duration_seconds' => (int) $stop->stop_duration_seconds,
            ];
        }

        ksort($events, SORT_NUMERIC);

        $timezone = $racePlan->timezone ?: 'Asia/Jakarta';
        $startAt = CarbonImmutable::instance($racePlan->start_at)->setTimezone($timezone);
        $paceSecondsPerKm = (int) $racePlan->target_pace_seconds_per_km;
        $paceVariabilityPercent = (int) ($racePlan->pace_variability_percent ?? 0);
        $pacingProfile = $this->buildPacingProfile($distanceMeters, $paceSecondsPerKm, $paceVariabilityPercent);
        $elapsedStopSeconds = 0;
        $schedule = [];

        foreach ($events as $event) {
            $movingSeconds = $this->movingSecondsAt($pacingProfile, $event['distance_meters']);
            $arrivalAt = $startAt->addSeconds($movingSeconds + $elapsedStopSeconds);
            $stopDurationSeconds = $event['kind'] === 'finish'
                ? 0
                : array_sum(array_column($event['stops'], 'duration_seconds'));
            $departureAt = $arrivalAt->addSeconds($stopDurationSeconds);

            $schedule[] = [
                ...$event,
                'stop_duration_seconds' => $stopDurationSeconds,
                'moving_time_seconds' => $movingSeconds,
                'elapsed_time_seconds' => $movingSeconds + $elapsedStopSeconds + $stopDurationSeconds,
                'arrival_at' => $arrivalAt->toIso8601String(),
                'departure_at' => $departureAt->toIso8601String(),
            ];

            $elapsedStopSeconds += $stopDurationSeconds;
        }

        return [
            'distance_meters' => $distanceMeters,
            'target_pace_seconds_per_km' => $paceSecondsPerKm,
            'pace_variability_percent' => $paceVariabilityPercent,
            'checkpoint_interval_meters' => $intervalMeters,
            'start_at' => $startAt->toIso8601String(),
            'estimated_moving_time_seconds' => (int) round(($paceSecondsPerKm * $distanceMeters) / 1_000),
            'estimated_stop_time_seconds' => $elapsedStopSeconds,
            'estimated_total_time_seconds' => (int) round(($paceSecondsPerKm * $distanceMeters) / 1_000) + $elapsedStopSeconds,
            'terrain_adjusted' => false,
            'schedule' => $schedule,
        ];
    }

    /**
     * Return moving-time offsets for track distances, reusing one pace profile
     * for the full route (used when a timestamped simulation file is generated).
     *
     * @param array<int, int> $distances
     * @return array<int, int>
     */
    public function movingSecondsForDistances(RacePlan $racePlan, Route $route, array $distances): array
    {
        $distanceMeters = (int) ($route->distance_meters ?? $route->routePoints->last()?->distance_from_start_meters ?? 0);
        $profile = $this->buildPacingProfile(
            $distanceMeters,
            (int) $racePlan->target_pace_seconds_per_km,
            (int) ($racePlan->pace_variability_percent ?? 0),
        );

        return array_map(fn (int $distance): int => $this->movingSecondsAt($profile, $distance), $distances);
    }

    /**
     * Create a repeatable pace profile that varies around the target pace while
     * preserving the target's total moving time. The four-kilometre wave is a
     * simple simulation, not a terrain-aware prediction.
     *
     * @return array<int, array{start: int, end: int, elapsed_start: float, duration: float}>
     */
    private function buildPacingProfile(int $distanceMeters, int $targetPace, int $variabilityPercent): array
    {
        $rawSegments = [];
        $rawTotalSeconds = 0.0;

        for ($start = 0; $start < $distanceMeters; $start += 1_000) {
            $end = min($distanceMeters, $start + 1_000);
            $length = $end - $start;
            $midpointKm = (($start + $end) / 2) / 1_000;
            $wave = sin(($midpointKm / 4) * 2 * M_PI);
            $factor = 1 + ($variabilityPercent / 100) * $wave;
            $rawDuration = ($targetPace * $length / 1_000) * $factor;
            $rawSegments[] = ['start' => $start, 'end' => $end, 'raw_duration' => $rawDuration];
            $rawTotalSeconds += $rawDuration;
        }

        if ($rawTotalSeconds <= 0) {
            return [];
        }

        $targetTotalSeconds = $targetPace * $distanceMeters / 1_000;
        $scale = $targetTotalSeconds / $rawTotalSeconds;
        $elapsedStart = 0.0;
        $profile = [];

        foreach ($rawSegments as $segment) {
            $duration = $segment['raw_duration'] * $scale;
            $profile[] = [
                'start' => $segment['start'],
                'end' => $segment['end'],
                'elapsed_start' => $elapsedStart,
                'duration' => $duration,
            ];
            $elapsedStart += $duration;
        }

        return $profile;
    }

    /** @param array<int, array{start: int, end: int, elapsed_start: float, duration: float}> $profile */
    private function movingSecondsAt(array $profile, int $distanceMeters): int
    {
        if ($profile === []) {
            return 0;
        }

        $low = 0;
        $high = count($profile) - 1;

        while ($low <= $high) {
            $middle = intdiv($low + $high, 2);
            $segment = $profile[$middle];

            if ($distanceMeters <= $segment['end']) {
                if ($distanceMeters < $segment['start']) {
                    $high = $middle - 1;
                    continue;
                }

                $ratio = max(0, min(1, ($distanceMeters - $segment['start']) / max(1, $segment['end'] - $segment['start'])));

                return (int) round($segment['elapsed_start'] + ($segment['duration'] * $ratio));
            }

            $low = $middle + 1;
        }

        $last = $profile[array_key_last($profile)];

        return (int) round($last['elapsed_start'] + $last['duration']);
    }
}
