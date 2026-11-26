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
        $elapsedStopSeconds = 0;
        $schedule = [];

        foreach ($events as $event) {
            $movingSeconds = (int) round(($paceSecondsPerKm * $event['distance_meters']) / 1_000);
            $arrivalAt = $startAt->addSeconds($movingSeconds + $elapsedStopSeconds);
            $stopDurationSeconds = array_sum(array_column($event['stops'], 'duration_seconds'));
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
            'checkpoint_interval_meters' => $intervalMeters,
            'start_at' => $startAt->toIso8601String(),
            'estimated_moving_time_seconds' => (int) round(($paceSecondsPerKm * $distanceMeters) / 1_000),
            'estimated_stop_time_seconds' => $elapsedStopSeconds,
            'estimated_total_time_seconds' => (int) round(($paceSecondsPerKm * $distanceMeters) / 1_000) + $elapsedStopSeconds,
            'terrain_adjusted' => false,
            'schedule' => $schedule,
        ];
    }
}
