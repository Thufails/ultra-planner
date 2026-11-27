<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fueling_plans', function (Blueprint $table) {
            $table->id();
            $table->foreignId('route_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('schedule_basis', 16)->default('time');
            $table->unsignedSmallInteger('carbohydrate_target_grams_per_hour')->nullable();
            $table->unsignedSmallInteger('fluid_target_ml_per_hour')->nullable();
            $table->unsignedSmallInteger('bottle_capacity_ml')->nullable();
            $table->unsignedInteger('schedule_interval_value')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fueling_plans');
    }
};
