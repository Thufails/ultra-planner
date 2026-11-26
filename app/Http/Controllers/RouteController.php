<?php

namespace App\Http\Controllers;

use App\Models\Route;
use App\Services\ElevationProfileService;
use App\Services\RouteGeometryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Contracts\View\View;
use Illuminate\Support\Facades\DB;

class RouteController extends Controller
{
    public function index(Request $request): JsonResponse|View
    {
        $routes = Route::query()
            ->select([
                'id',
                'name',
                'distance_meters',
                'track_points_count',
                'created_at',
                'updated_at',
            ])
            ->orderByDesc('updated_at')
            ->paginate(15);

        if (! $request->expectsJson()) {
            return view('routes.index', compact('routes'));
        }

        return response()->json($routes);
    }

    public function create(): View
    {
        return view('routes.editor', ['route' => null]);
    }

    public function store(Request $request, ElevationProfileService $elevation, RouteGeometryService $geometry): JsonResponse
    {
        $validated = $request->validate($this->storeRules());

        $route = DB::transaction(function () use ($validated, $elevation, $geometry): Route {
            $route = Route::create([
                'name' => $validated['name'],
                'routing_mode' => $validated['routing_mode'] ?? 'direct',
            ]);

            $this->replaceControlPoints($route, $validated['control_points']);

            if (array_key_exists('route_points', $validated)) {
                $this->replaceTrackPoints($route, $validated['route_points'], $elevation, $geometry);
            }

            if (array_key_exists('race_plan', $validated)) {
                $this->saveRacePlan($route, $validated['race_plan']);
            }

            return $route;
        });

        return response()->json(
            $route->load(['routeControlPoints', 'routePoints', 'waypoints']),
            201,
        );
    }

    public function show(Request $request, Route $route): JsonResponse|View
    {
        $route->load(['routeControlPoints', 'routePoints', 'waypoints', 'racePlan.stops.waypoint']);

        if (! $request->expectsJson()) {
            return view('routes.show', compact('route'));
        }

        return response()->json($route);
    }

    public function edit(Route $route): View
    {
        $route->load(['routeControlPoints', 'routePoints', 'waypoints', 'racePlan.stops']);

        return view('routes.editor', compact('route'));
    }

    public function update(Request $request, Route $route, ElevationProfileService $elevation, RouteGeometryService $geometry): JsonResponse
    {
        $validated = $request->validate($this->updateRules());

        DB::transaction(function () use ($validated, $route, $elevation, $geometry): void {
            if (array_key_exists('name', $validated)) {
                $route->name = $validated['name'];
                $route->save();
            }

            if (array_key_exists('routing_mode', $validated)) {
                $route->routing_mode = $validated['routing_mode'];
                $route->save();
            }

            $controlPointsChanged = array_key_exists('control_points', $validated);
            $trackPointsProvided = array_key_exists('route_points', $validated);

            if ($controlPointsChanged) {
                $this->replaceControlPoints($route, $validated['control_points']);
            }

            if ($trackPointsProvided) {
                $this->replaceTrackPoints($route, $validated['route_points'], $elevation, $geometry);
            } elseif ($controlPointsChanged) {
                // The old generated track no longer matches the edited control points.
                $this->replaceTrackPoints($route, [], $elevation, $geometry);
            }

            if (array_key_exists('race_plan', $validated)) {
                $this->saveRacePlan($route, $validated['race_plan']);
            }

            $route->touch();
        });

        return response()->json(
            $route->refresh()->load(['routeControlPoints', 'routePoints', 'waypoints']),
        );
    }

    public function destroy(Route $route): Response
    {
        DB::transaction(fn () => $route->delete());

        return response()->noContent();
    }

    private function storeRules(): array
    {
        return [
            'name' => ['required', 'string', 'max:150'],
            'routing_mode' => ['sometimes', 'required', 'in:direct,foot'],
            'control_points' => ['required', 'array', 'min:2'],
            'control_points.*.latitude' => ['required', 'numeric', 'between:-90,90'],
            'control_points.*.longitude' => ['required', 'numeric', 'between:-180,180'],
            'route_points' => ['sometimes', 'array', 'min:2'],
            'route_points.*.latitude' => ['required', 'numeric', 'between:-90,90'],
            'route_points.*.longitude' => ['required', 'numeric', 'between:-180,180'],
            'route_points.*.elevation_meters' => ['nullable', 'numeric', 'between:-12000,10000'],
            'route_points.*.track_segment_index' => ['sometimes', 'integer', 'min:0'],
            'race_plan' => ['sometimes', 'array'],
            'race_plan.start_at' => ['required_with:race_plan', 'date_format:Y-m-d\\TH:i'],
            'race_plan.timezone' => ['required_with:race_plan', 'timezone'],
            'race_plan.target_pace_seconds_per_km' => ['required_with:race_plan', 'integer', 'between:60,3600'],
            'race_plan.pace_variability_percent' => ['sometimes', 'required_with:race_plan', 'integer', 'between:0,50'],
            'race_plan.checkpoint_interval_meters' => ['required_with:race_plan', 'integer', 'between:500,100000'],
            'race_plan.stops' => ['present_with:race_plan', 'array'],
            'race_plan.stops.*.waypoint_id' => ['required', 'integer', 'distinct', 'exists:waypoints,id'],
            'race_plan.stops.*.stop_duration_seconds' => ['required', 'integer', 'between:0,86400'],
        ];
    }

    private function updateRules(): array
    {
        return [
            'name' => ['sometimes', 'required', 'string', 'max:150'],
            'routing_mode' => ['sometimes', 'required', 'in:direct,foot'],
            'control_points' => ['sometimes', 'required', 'array', 'min:2'],
            'control_points.*.latitude' => ['required', 'numeric', 'between:-90,90'],
            'control_points.*.longitude' => ['required', 'numeric', 'between:-180,180'],
            'route_points' => ['sometimes', 'required', 'array', 'min:2'],
            'route_points.*.latitude' => ['required', 'numeric', 'between:-90,90'],
            'route_points.*.longitude' => ['required', 'numeric', 'between:-180,180'],
            'route_points.*.elevation_meters' => ['nullable', 'numeric', 'between:-12000,10000'],
            'route_points.*.track_segment_index' => ['sometimes', 'integer', 'min:0'],
            'race_plan' => ['sometimes', 'array'],
            'race_plan.start_at' => ['required_with:race_plan', 'date_format:Y-m-d\\TH:i'],
            'race_plan.timezone' => ['required_with:race_plan', 'timezone'],
            'race_plan.target_pace_seconds_per_km' => ['required_with:race_plan', 'integer', 'between:60,3600'],
            'race_plan.pace_variability_percent' => ['sometimes', 'required_with:race_plan', 'integer', 'between:0,50'],
            'race_plan.checkpoint_interval_meters' => ['required_with:race_plan', 'integer', 'between:500,100000'],
            'race_plan.stops' => ['present_with:race_plan', 'array'],
            'race_plan.stops.*.waypoint_id' => ['required', 'integer', 'distinct', 'exists:waypoints,id'],
            'race_plan.stops.*.stop_duration_seconds' => ['required', 'integer', 'between:0,86400'],
        ];
    }

    private function replaceControlPoints(Route $route, array $points): void
    {
        $route->routeControlPoints()->delete();

        $route->routeControlPoints()->createMany(
            collect($points)
                ->values()
                ->map(fn (array $point, int $index): array => [
                    'sequence' => $index + 1,
                    'latitude' => $point['latitude'],
                    'longitude' => $point['longitude'],
                ])
                ->all(),
        );
    }

    private function replaceTrackPoints(Route $route, array $points, ElevationProfileService $elevation, RouteGeometryService $geometry): void
    {
        $route->routePoints()->delete();

        if ($points === []) {
            $route->forceFill([
                'distance_meters' => null,
                'elevation_gain_meters' => null,
                'elevation_loss_meters' => null,
                'elevation_source' => null,
                'track_points_count' => 0,
            ])->save();

            $route->waypoints()->update(['distance_meters' => null]);

            return;
        }

        $distanceFromStart = 0.0;
        $previousPoint = null;
        $normalizedPoints = [];

        foreach (array_values($points) as $index => $point) {
            $segmentIndex = (int) ($point['track_segment_index'] ?? 0);

            if ($previousPoint !== null && $segmentIndex === $previousPoint['segment_index']) {
                $distanceFromStart += $geometry->distanceBetweenCoordinates(
                    (float) $previousPoint['latitude'],
                    (float) $previousPoint['longitude'],
                    (float) $point['latitude'],
                    (float) $point['longitude'],
                );
            }

            $normalizedPoints[] = [
                'sequence' => $index + 1,
                'latitude' => $point['latitude'],
                'longitude' => $point['longitude'],
                'elevation_meters' => $point['elevation_meters'] ?? null,
                'distance_from_start_meters' => (int) round($distanceFromStart),
                'track_segment_index' => $segmentIndex,
            ];

            $previousPoint = [
                'latitude' => $point['latitude'],
                'longitude' => $point['longitude'],
                'segment_index' => $segmentIndex,
            ];
        }

        $route->routePoints()->createMany($normalizedPoints);
        $elevationPointCount = collect($normalizedPoints)
            ->filter(fn (array $point): bool => $point['elevation_meters'] !== null)
            ->count();
        [$elevationGain, $elevationLoss] = $elevation->calculateGainLoss($normalizedPoints);
        $route->forceFill([
            'distance_meters' => (int) round($distanceFromStart),
            'elevation_gain_meters' => $elevationPointCount >= 2 ? $elevationGain : null,
            'elevation_loss_meters' => $elevationPointCount >= 2 ? $elevationLoss : null,
            'elevation_source' => $elevationPointCount >= 2 ? 'SRTM 30m' : null,
            'track_points_count' => count($normalizedPoints),
        ])->save();

        $route->waypoints->each(function ($waypoint) use ($normalizedPoints, $geometry): void {
            $waypoint->distance_meters = $geometry->distanceAlongTrackToCoordinate(
                $normalizedPoints,
                (float) $waypoint->latitude,
                (float) $waypoint->longitude,
            );
            $waypoint->save();
        });
    }

    /** @param array<string, mixed> $data */
    private function saveRacePlan(Route $route, array $data): void
    {
        if ($route->distance_meters === null || $route->distance_meters <= 0 || $route->routePoints()->count() < 2) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'race_plan' => 'Rute harus memiliki jarak sebelum rencana waktu bisa disimpan.',
            ]);
        }

        $stops = $data['stops'] ?? [];
        $waypointIds = collect($stops)->pluck('waypoint_id')->map(fn ($id): int => (int) $id);
        $matchingCount = $route->waypoints()->whereIn('id', $waypointIds)->count();

        if ($matchingCount !== $waypointIds->unique()->count()) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'race_plan.stops' => 'Titik berhenti harus berasal dari rute yang sedang direncanakan.',
            ]);
        }

        if ($waypointIds->isNotEmpty() && $route->waypoints()->whereIn('id', $waypointIds)->whereNull('distance_meters')->exists()) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'race_plan.stops' => 'Titik berhenti harus memiliki posisi pada lintasan rute.',
            ]);
        }

        $startAt = \Carbon\CarbonImmutable::createFromFormat(
            'Y-m-d\\TH:i',
            $data['start_at'],
            $data['timezone'],
        )->utc();

        $plan = $route->racePlan()->updateOrCreate([], [
            'start_at' => $startAt,
            'timezone' => $data['timezone'],
            'target_pace_seconds_per_km' => $data['target_pace_seconds_per_km'],
            'pace_variability_percent' => $data['pace_variability_percent'] ?? 0,
            'checkpoint_interval_meters' => $data['checkpoint_interval_meters'],
        ]);

        $plan->stops()->delete();
        if ($stops !== []) {
            $plan->stops()->createMany($stops);
        }
    }

}
