<?php

use App\Http\Controllers\RouteController;
use App\Http\Controllers\RouteCheckpointController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\ElevationPreviewController;
use App\Http\Controllers\RouteGpxExportController;
use App\Http\Controllers\RacePlanActivityGpxExportController;
use App\Http\Controllers\LocationSearchController;
use App\Http\Controllers\RoutePreviewController;
use App\Http\Controllers\RouteWaypointController;
use App\Http\Controllers\RacePlanController;
use Illuminate\Support\Facades\Route;

Route::get('/', DashboardController::class)->name('dashboard');

Route::get('routes/create', [RouteController::class, 'create'])->name('routes.create');
Route::get('routes/location-search', LocationSearchController::class)
    ->middleware('throttle:30,1')
    ->name('routes.location-search');
Route::post('routes/elevation-preview', ElevationPreviewController::class)
    ->middleware('throttle:30,1')
    ->name('routes.elevation-preview');
Route::post('routes/preview', RoutePreviewController::class)
    ->middleware('throttle:30,1')
    ->name('routes.preview');
Route::get('routes/{route}/export/gpx', RouteGpxExportController::class)
    ->name('routes.export.gpx');
Route::get('routes/{route}/race-plan/export/activity-gpx', RacePlanActivityGpxExportController::class)
    ->name('routes.race-plan.export.activity-gpx');
Route::get('routes/{route}/checkpoints', RouteCheckpointController::class)
    ->name('routes.checkpoints.index');
Route::apiResource('routes.waypoints', RouteWaypointController::class)
    ->only(['index', 'store', 'update', 'destroy']);
Route::get('routes/{route}/race-plan', [RacePlanController::class, 'show'])
    ->name('routes.race-plan.show');
Route::post('routes/{route}/race-plan', [RacePlanController::class, 'store'])
    ->name('routes.race-plan.store');
Route::put('routes/{route}/race-plan', [RacePlanController::class, 'update'])
    ->name('routes.race-plan.update');
Route::delete('routes/{route}/race-plan', [RacePlanController::class, 'destroy'])
    ->name('routes.race-plan.destroy');
Route::get('routes/{route}/edit', [RouteController::class, 'edit'])->name('routes.edit');

Route::apiResource('routes', RouteController::class);
