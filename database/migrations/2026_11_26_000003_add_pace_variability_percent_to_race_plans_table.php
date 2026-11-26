<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('race_plans', function (Blueprint $table) {
            $table->unsignedTinyInteger('pace_variability_percent')
                ->default(0)
                ->after('target_pace_seconds_per_km');
        });
    }

    public function down(): void
    {
        Schema::table('race_plans', function (Blueprint $table) {
            $table->dropColumn('pace_variability_percent');
        });
    }
};
