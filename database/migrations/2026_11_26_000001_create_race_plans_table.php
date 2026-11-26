<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('race_plans', function (Blueprint $table) {
            $table->id();
            $table->foreignId('route_id')->unique()->constrained()->cascadeOnDelete();
            $table->dateTime('start_at')->nullable();
            $table->string('timezone', 64)->default('Asia/Jakarta');
            $table->unsignedSmallInteger('target_pace_seconds_per_km')->nullable();
            $table->unsignedInteger('checkpoint_interval_meters')->default(5_000);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('race_plans');
    }
};
