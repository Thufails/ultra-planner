<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable([
    'race_plan_id',
    'waypoint_id',
    'stop_duration_seconds',
])]
class RacePlanStop extends Model
{
    protected function casts(): array
    {
        return [
            'stop_duration_seconds' => 'integer',
        ];
    }

    public function racePlan(): BelongsTo
    {
        return $this->belongsTo(RacePlan::class);
    }

    public function waypoint(): BelongsTo
    {
        return $this->belongsTo(Waypoint::class);
    }
}
