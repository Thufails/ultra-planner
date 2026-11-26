<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable([
    'route_id',
    'start_at',
    'timezone',
    'target_pace_seconds_per_km',
    'pace_variability_percent',
    'checkpoint_interval_meters',
])]
class RacePlan extends Model
{
    protected function casts(): array
    {
        return [
            'start_at' => 'datetime',
            'target_pace_seconds_per_km' => 'integer',
            'pace_variability_percent' => 'integer',
            'checkpoint_interval_meters' => 'integer',
        ];
    }

    public function route(): BelongsTo
    {
        return $this->belongsTo(Route::class);
    }

    public function stops(): HasMany
    {
        return $this->hasMany(RacePlanStop::class);
    }
}
