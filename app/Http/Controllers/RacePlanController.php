<?php

namespace App\Http\Controllers;

use App\Models\RacePlan;
use App\Models\Route;
use App\Services\RacePlanCalculator;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;

class RacePlanController extends Controller
{
    public function show(Route $route, RacePlanCalculator $calculator): JsonResponse
    {
        $plan = $route->racePlan()->with('stops.waypoint')->first();
        abort_if($plan === null, 404, 'Rute ini belum memiliki race plan.');

        return $this->responseFor($plan, $route, $calculator);
    }

    public function store(Request $request, Route $route, RacePlanCalculator $calculator): JsonResponse
    {
        $validated = $request->validate($this->rules());
        $this->assertRouteCanHavePlan($route);

        if ($route->racePlan()->exists()) {
            throw ValidationException::withMessages([
                'race_plan' => 'Race plan sudah ada. Gunakan endpoint update untuk mengubahnya.',
            ]);
        }

        $plan = DB::transaction(function () use ($route, $validated): RacePlan {
            $plan = $route->racePlan()->create($this->planAttributes($validated));
            $this->syncStops($plan, $route, $validated['stops']);

            return $plan->load('stops.waypoint');
        });

        return $this->responseFor($plan, $route, $calculator, 201);
    }

    public function update(Request $request, Route $route, RacePlanCalculator $calculator): JsonResponse
    {
        $plan = $route->racePlan()->with('stops.waypoint')->first();
        abort_if($plan === null, 404, 'Race plan tidak ditemukan.');

        $validated = $request->validate($this->rules(partial: true));
        $this->assertRouteCanHavePlan($route);

        $plan = DB::transaction(function () use ($plan, $route, $validated): RacePlan {
            $attributes = $this->planAttributes($validated, $plan);
            $plan->fill($attributes)->save();

            if (array_key_exists('stops', $validated)) {
                $this->syncStops($plan, $route, $validated['stops']);
            }

            return $plan->refresh()->load('stops.waypoint');
        });

        return $this->responseFor($plan, $route, $calculator);
    }

    public function destroy(Route $route): Response
    {
        $plan = $route->racePlan;
        abort_if($plan === null, 404, 'Race plan tidak ditemukan.');

        DB::transaction(fn () => $plan->delete());

        return response()->noContent();
    }

    private function rules(bool $partial = false): array
    {
        $required = $partial ? ['sometimes', 'required'] : ['required'];

        return [
            'start_at' => [...$required, 'date_format:Y-m-d\\TH:i'],
            'timezone' => ['sometimes', 'required', 'timezone'],
            'target_pace_seconds_per_km' => [...$required, 'integer', 'between:60,3600'],
            'pace_variability_percent' => ['sometimes', 'required', 'integer', 'between:0,50'],
            'checkpoint_interval_meters' => [...$required, 'integer', 'between:500,100000'],
            'stops' => [$partial ? 'sometimes' : 'present', 'array'],
            'stops.*.waypoint_id' => ['required', 'integer', 'distinct', 'exists:waypoints,id'],
            'stops.*.stop_duration_seconds' => ['required', 'integer', 'between:0,86400'],
        ];
    }

    /** @param array<string, mixed> $validated */
    private function planAttributes(array $validated, ?RacePlan $existing = null): array
    {
        $attributes = [];

        if (array_key_exists('timezone', $validated)) {
            $attributes['timezone'] = $validated['timezone'];
        } elseif ($existing === null) {
            $attributes['timezone'] = 'Asia/Jakarta';
        }

        if (array_key_exists('start_at', $validated)) {
            $timezone = $attributes['timezone'] ?? $existing?->timezone ?? 'Asia/Jakarta';
            $attributes['start_at'] = CarbonImmutable::createFromFormat(
                'Y-m-d\\TH:i',
                $validated['start_at'],
                $timezone,
            )->utc();
        }

        foreach (['target_pace_seconds_per_km', 'pace_variability_percent', 'checkpoint_interval_meters'] as $field) {
            if (array_key_exists($field, $validated)) {
                $attributes[$field] = $validated[$field];
            }
        }

        return $attributes;
    }

    /** @param array<int, array{waypoint_id: int, stop_duration_seconds: int}> $stops */
    private function syncStops(RacePlan $plan, Route $route, array $stops): void
    {
        $waypointIds = collect($stops)->pluck('waypoint_id')->map(fn ($id): int => (int) $id);
        $matchingCount = $route->waypoints()->whereIn('id', $waypointIds)->count();

        if ($matchingCount !== $waypointIds->unique()->count()) {
            throw ValidationException::withMessages([
                'stops' => 'Setiap titik berhenti harus berasal dari rute yang sedang direncanakan.',
            ]);
        }

        if ($waypointIds->isNotEmpty() && $route->waypoints()->whereIn('id', $waypointIds)->whereNull('distance_meters')->exists()) {
            throw ValidationException::withMessages([
                'stops' => 'Titik berhenti harus memiliki posisi yang terhubung dengan lintasan rute.',
            ]);
        }

        if ($waypointIds->isEmpty()) {
            $plan->stops()->delete();

            return;
        }

        $plan->stops()->whereNotIn('waypoint_id', $waypointIds)->delete();

        foreach ($stops as $stop) {
            $plan->stops()->updateOrCreate(
                ['waypoint_id' => $stop['waypoint_id']],
                ['stop_duration_seconds' => $stop['stop_duration_seconds']],
            );
        }
    }

    private function assertRouteCanHavePlan(Route $route): void
    {
        if ($route->distance_meters === null || $route->distance_meters <= 0 || $route->routePoints()->count() < 2) {
            throw ValidationException::withMessages([
                'route' => 'Rute harus memiliki lintasan dan jarak sebelum race plan dibuat.',
            ]);
        }
    }

    private function responseFor(RacePlan $plan, Route $route, RacePlanCalculator $calculator, int $status = 200): JsonResponse
    {
        try {
            $estimate = $calculator->calculate($plan, $route);
        } catch (InvalidArgumentException $exception) {
            return response()->json(['message' => $exception->getMessage()], 422);
        }

        return response()->json([
            'race_plan' => $plan,
            'estimate' => $estimate,
        ], $status);
    }
}
