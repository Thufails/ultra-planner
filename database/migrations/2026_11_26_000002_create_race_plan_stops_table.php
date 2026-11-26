<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('race_plan_stops', function (Blueprint $table) {
            $table->id();
            $table->foreignId('race_plan_id')->constrained()->cascadeOnDelete();
            $table->foreignId('waypoint_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('stop_duration_seconds')->default(0);
            $table->timestamps();

            $table->unique(['race_plan_id', 'waypoint_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('race_plan_stops');
    }
};
